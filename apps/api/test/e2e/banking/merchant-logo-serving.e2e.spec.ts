import {getQueueToken} from '@nestjs/bullmq';
import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import {MERCHANT_ERROR_MESSAGES} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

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
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {type MerchantSources, markedArtwork, mockMerchantSources} from '../../utils/merchant-sources';
import {createOwner, storeBankData} from '../../utils/owner';

enableMerchantLogosE2e();

const sha256 = (source: Buffer) => createHash('sha256').update(source).digest('hex');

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
	let config: ConfigService;
	let sources: MerchantSources;

	beforeAll(async () => {
		logos = getApp().get(getRepositoryToken(MerchantLogo));
		merchants = getApp().get(getRepositoryToken(Merchant));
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

	it.each<{state: string; change: (logoId: string) => unknown}>([
		{
			state: 'merchant logos are switched off',
			change: () => config.set('MERCHANT_LOGOS_ENABLED', false),
		},
		{
			state: 'the logo has gone missing',
			change: (logoId) => logos.update(logoId, {status: 'MISSING'}),
		},
	])('refuses a logo once $state', async ({change}) => {
		const {agent, logoUrl, logoId} = await ownerWithLogo('Example Refused', await markedArtwork('#aa2233'));
		await getPng(agent, logoUrl).expect(200);
		await change(logoId);
		const refused = await agent.get(logoUrl).expect(404);
		expect(refused.headers).not.toHaveProperty('cache-control');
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
