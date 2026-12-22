import {getQueueToken} from '@nestjs/bullmq';
import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import {MERCHANT_ERROR_MESSAGES} from '@wisp/contracts';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {
	FETCH_MERCHANT_LOGO_JOB,
	FILL_MERCHANT_LOGO_COLORS_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	MERCHANT_LOGO_RECONCILE_SCHEDULER_ID,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {bankRow, named} from '../../utils/bank-rows';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {type MerchantSources, markedArtwork, mockMerchantSources, plainArtwork} from '../../utils/merchant-sources';
import {createOwner, storeBankData} from '../../utils/owner';

enableMerchantLogosE2e();

const MASK_CACHE_PREFIX = 'merchant-logo:mask-v3:';
const MASK_CACHE_INDEX = `${MASK_CACHE_PREFIX}index`;

const sha256 = (source: Buffer | string) => createHash('sha256').update(source).digest('hex');
const maskKey = (source: Buffer, prefix = MASK_CACHE_PREFIX) => prefix + sha256(source);

function getPng(agent: TestAgent, url: string) {
	return agent
		.get(url)
		.buffer(true)
		.parse((response, callback) => {
			const chunks: Buffer[] = [];
			response.on('data', (chunk: Buffer) => chunks.push(chunk));
			response.on('end', () => callback(null, Buffer.concat(chunks)));
		});
}

describe('Merchant logo images', () => {
	jest.setTimeout(30_000);

	let logos: Repository<MerchantLogo>;
	let merchants: Repository<Merchant>;
	let redis: Redis;
	let config: ConfigService;
	let sources: MerchantSources;

	beforeAll(async () => {
		logos = getApp().get(getRepositoryToken(MerchantLogo));
		merchants = getApp().get(getRepositoryToken(Merchant));
		redis = getApp().get<Redis>(REDIS);
		config = getApp().get(ConfigService);
		sources = await mockMerchantSources();
	});

	beforeEach(() => sources.reset());

	afterEach(() => {
		config.set('MERCHANT_LOGOS_ENABLED', true);
		config.set('MERCHANT_LOGOS_CACHED_ONLY', false);
	});

	afterAll(() => jest.restoreAllMocks());

	async function ownerWithLogo(brand: string, artwork: Buffer) {
		const image = await sharp(artwork).resize(128, 128).png().toBuffer();
		const owner = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								bankRow('2026-10-12', '-3.00', {
									...named(brand),
									transactionType: 'CARD_PAYMENT',
									merchant: {brand, logo: image.toString('base64')},
								}),
							],
						},
					],
				},
			],
		});
		const purchase = owner.bankData[0].bankAccounts[0].transactionIds[0];
		const {body} = await owner.agent.get(`/bank-transactions/${purchase}`).expect(200);
		const logoUrl = body.merchantLogoUrl as string;
		const [, , logoId, version] = logoUrl.split('/');
		expect(version).toBe(sha256(image));
		return {...owner, image, logoUrl, logoId};
	}

	it('serves a merchant’s logo to its owner only', async () => {
		const {agent, image, logoUrl} = await ownerWithLogo('Example Served', await markedArtwork('#22aa33'));
		const other = await createOwner();

		const served = await getPng(agent, logoUrl)
			.expect(200)
			.expect('Content-Type', 'image/png')
			.expect('Cache-Control', 'private, max-age=31536000, immutable');

		expect(served.body).toEqual(image);
		const refused = await other.agent.get(logoUrl).expect(404);
		expect(refused.headers).not.toHaveProperty('cache-control');
		expect(refused.body).toEqual({
			statusCode: 404,
			code: 'merchant_logo_not_found',
			message: MERCHANT_ERROR_MESSAGES.merchant_logo_not_found,
		});
		await agent.get(logoUrl.replace(/[0-9a-f]{64}$/, 'b'.repeat(64))).expect(404);
		await request(getApp().getHttpServer()).get(logoUrl).expect(401);
	});

	it('serves a logo’s mask in every version and caches each for a week, leaving the logo as it was', async () => {
		const {agent, image, logoUrl, logoId} = await ownerWithLogo('Example Masked', await markedArtwork('#3322aa'));
		const before = await logos.findOneByOrFail({id: logoId});
		const maskUrl = `${logoUrl}/mask-v3`;

		const mask = await getPng(agent, maskUrl)
			.expect(200)
			.expect('Content-Type', 'image/png')
			.expect('Cache-Control', 'private, max-age=31536000, immutable')
			.expect('Cross-Origin-Resource-Policy', 'same-site');

		const {data: rgba, info} = await sharp(mask.body as Buffer)
			.ensureAlpha()
			.raw()
			.toBuffer({resolveWithObject: true});
		expect(info).toMatchObject({width: 128, height: 128, channels: 4});
		const alpha = Array.from(rgba).filter((_, index) => index % 4 === 3);
		expect(Math.max(...alpha)).toBe(255);
		expect(alpha[0]).toBe(0);
		expect(alpha.some((value) => value > 0 && value < 255)).toBe(true);
		expect(await redis.getBuffer(maskKey(image))).toEqual(mask.body);
		expect(await redis.ttl(maskKey(image))).toBeGreaterThan(0);
		expect(await redis.ttl(maskKey(image))).toBeLessThanOrEqual(7 * 24 * 60 * 60);
		expect((await getPng(agent, maskUrl).expect(200)).body).toEqual(mask.body);
		for (const algorithm of ['mask-v1', 'mask-v2']) {
			const previous = await getPng(agent, `${logoUrl}/${algorithm}`)
				.expect(200)
				.expect('Cache-Control', 'private, max-age=31536000, immutable');
			expect(await redis.getBuffer(maskKey(image, `merchant-logo:${algorithm}:`))).toEqual(previous.body);
		}
		expect((await getPng(agent, logoUrl).expect(200)).body).toEqual(image);
		expect(await logos.findOneByOrFail({id: logoId})).toEqual(before);
	});

	it.each([
		{request: 'another owner’s logo', url: (logoUrl: string) => `${logoUrl}/mask-v3`, byOther: true},
		{
			request: 'a version the logo does not have',
			url: (logoUrl: string) => `${logoUrl.replace(/[0-9a-f]{64}$/, 'b'.repeat(64))}/mask-v3`,
		},
		{request: 'an unknown mask version', url: (logoUrl: string) => `${logoUrl}/mask-v4`},
		{
			request: 'a mask while merchant logos are switched off',
			url: (logoUrl: string) => `${logoUrl}/mask-v3`,
			change: async () => config.set('MERCHANT_LOGOS_ENABLED', false),
		},
		{
			request: 'the mask of a logo that has gone missing',
			url: (logoUrl: string) => `${logoUrl}/mask-v3`,
			change: async (logoId: string) => void (await logos.update(logoId, {status: 'MISSING'})),
		},
	] as {
		request: string;
		url: (logoUrl: string) => string;
		byOther?: boolean;
		change?: (logoId: string) => Promise<void>;
	}[])('refuses $request before looking for a cached mask', async ({url, byOther, change}) => {
		const {agent, logoUrl, logoId} = await ownerWithLogo('Example Refused', await markedArtwork('#aa2233'));
		await getPng(agent, `${logoUrl}/mask-v3`).expect(200);
		const caller = byOther ? (await createOwner()).agent : agent;
		await change?.(logoId);
		const lookup = jest.spyOn(redis, 'getBuffer');
		try {
			const refused = await caller.get(url(logoUrl)).expect(404);
			expect(refused.headers).not.toHaveProperty('cache-control');
			expect(lookup).not.toHaveBeenCalled();
		} finally {
			lookup.mockRestore();
		}
	});

	it('answers that a plain logo has no mask, and caches nothing', async () => {
		const {agent, image, logoUrl} = await ownerWithLogo('Example Plain Logo', await plainArtwork(180, '#cc3322'));

		for (let attempt = 0; attempt < 2; attempt++) {
			const {headers} = await agent.get(`${logoUrl}/mask-v3`).expect(404);
			expect(headers).not.toHaveProperty('cache-control');
			expect(await redis.exists(maskKey(image))).toBe(0);
		}
	});

	it('stores a mask once for concurrent requests, and again after a cache failure', async () => {
		const {agent, image, logoUrl} = await ownerWithLogo('Example Shared', await markedArtwork('#118844'));
		const key = maskKey(image);
		const maskUrl = `${logoUrl}/mask-v3`;
		await listenOnLoopback();
		const stores = jest.spyOn(redis, 'eval');
		const storesOfMask = () => stores.mock.calls.filter((args) => (args as unknown[]).includes(key)).length;
		try {
			const images = await Promise.all(Array.from({length: 8}, () => getPng(agent, maskUrl).expect(200)));
			for (const {body} of images) expect(body).toEqual(images[0].body);
			expect(storesOfMask()).toBe(1);
			expect((await getPng(agent, maskUrl).expect(200)).body).toEqual(images[0].body);
			expect(storesOfMask()).toBe(1);
			expect(await redis.getBuffer(key)).toEqual(images[0].body);
			stores.mockRestore();

			for (const operation of ['getBuffer', 'eval'] as const) {
				await redis.del(key);
				const run = redis[operation].bind(redis) as (...args: unknown[]) => Promise<unknown>;
				let failed = false;
				const fault = jest.spyOn(redis, operation).mockImplementation(((...args: unknown[]) => {
					if (failed || !args.includes(key)) return run(...args);
					failed = true;
					return Promise.reject(new Error('Synthetic cache failure'));
				}) as never);
				try {
					await agent.get(maskUrl).expect(500);
					expect(failed).toBe(true);
					expect((await getPng(agent, maskUrl).expect(200)).body).toEqual(images[0].body);
				} finally {
					fault.mockRestore();
				}
			}
		} finally {
			stores.mockRestore();
		}
	});

	it('keeps at most 256 masks in the cache, dropping the oldest', async () => {
		const {agent, image, logoUrl} = await ownerWithLogo('Example Newest', await markedArtwork('#884411'));
		const cached = await redis.zrange(MASK_CACHE_INDEX, 0, -1);
		await redis.del(MASK_CACHE_INDEX, ...cached);
		const full = Array.from({length: 256}, (_, index) => MASK_CACHE_PREFIX + sha256(`synthetic-${index}`));
		const fill = redis.multi();
		for (const [index, key] of full.entries()) fill.set(key, 'mask', 'EX', 60).zadd(MASK_CACHE_INDEX, index, key);
		await fill.exec();

		await getPng(agent, `${logoUrl}/mask-v3`).expect(200);

		expect(await redis.zcard(MASK_CACHE_INDEX)).toBe(256);
		expect(await redis.exists(full[0])).toBe(0);
		expect(await redis.exists(full[1])).toBe(1);
		expect(await redis.exists(maskKey(image))).toBe(1);
		expect(await redis.ttl(MASK_CACHE_INDEX)).toBeGreaterThan(0);
	});

	it('serves cached logos with acquisition and identification disabled', async () => {
		const {id, agent, logoUrl, logoId} = await ownerWithLogo('Example Cached', await markedArtwork('#224488'));
		const storePurchase = (name: string) =>
			storeBankData(agent, {
				accounts: [
					{transactions: [bankRow('2026-10-12', '-4.00', {...named(name), transactionType: 'CARD_PAYMENT'})]},
				],
			});
		sources.outages.identification = true;
		await storePurchase('Example Pending');
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		sources.outages.identification = false;
		const readMerchants = () => merchants.find({where: {accountId: id}, order: {key: 'ASC'}});
		const before = await readMerchants();
		expect(before.map(({key, status}) => ({key, status}))).toEqual([
			{key: 'example cached', status: 'IDENTIFIED'},
			{key: 'example pending', status: 'PENDING'},
		]);
		const logoBefore = await logos.findOneByOrFail({id: logoId});
		expect(logoBefore.retryAfter!.getTime()).toBeLessThan(Date.now());
		for (const spy of [sources.identify, sources.fetch, sources.findLogo]) spy.mockClear();
		const queue = getApp().get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE));
		config.set('MERCHANT_LOGOS_CACHED_ONLY', true);

		await getPng(agent, logoUrl).expect(200);
		await getPng(agent, `${logoUrl}/mask-v3`).expect(200);
		for (const operation of [
			() => storePurchase('Example Unseen'),
			() => runJob({queue: MERCHANT_LOGO_QUEUE, job: RECONCILE_MERCHANT_LOGOS_JOB}),
			() =>
				runJob({
					queue: MERCHANT_LOGO_QUEUE,
					job: IDENTIFY_MERCHANTS_JOB,
					data: {merchantIds: [before[1].id]},
				}),
			() => runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId}}),
		]) {
			await operation();
			await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
			expect(await readMerchants()).toEqual(before);
			expect(await logos.findOneByOrFail({id: logoId})).toEqual(logoBefore);
			for (const spy of [sources.identify, sources.fetch, sources.findLogo]) expect(spy).not.toHaveBeenCalled();
		}

		await queue.pause();
		config.set('NODE_ENV', 'development');
		try {
			await getApp().get(MerchantLogoService).onApplicationBootstrap();
			expect(await queue.getJobSchedulers()).toEqual([]);
			const jobs = await queue.getJobs(['waiting', 'active', 'delayed']);
			expect(jobs.map(({name}) => name)).toEqual([FILL_MERCHANT_LOGO_COLORS_JOB]);
		} finally {
			config.set('NODE_ENV', 'test');
			await queue.removeJobScheduler(MERCHANT_LOGO_RECONCILE_SCHEDULER_ID);
			await queue.drain(true);
			await queue.resume();
		}
	});
});
