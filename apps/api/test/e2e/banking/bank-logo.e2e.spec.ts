import {INestApplication} from '@nestjs/common';
import {BANK_LOGO_ERROR_MESSAGES} from '@wisp/contracts';
import Redis from 'ioredis';
import sharp from 'sharp';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {LogoCache} from '@modules/banking/bank-logos/logo-cache';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

const SOURCE = 'https://enablebanking.com/brands/XX/Example/';
const METADATA = '/bank-connections/aspsps/logos/XX/RXhhbXBsZSBCYW5rIEEvUyAmIMOJcGFyZ25l';
const logoPng = (background: string) =>
	sharp({create: {width: 40, height: 20, channels: 4, background}})
		.png()
		.toBuffer();

describe('bank logo delivery', () => {
	let app: INestApplication;
	let fetchImage: jest.SpyInstance;
	let getAspsps: jest.SpyInstance;
	beforeAll(async () => {
		app = getApp();
		const png = await logoPng('#00145a');
		fetchImage = jest.spyOn(MerchantSiteFetcher.prototype, 'fetch').mockResolvedValue({bytes: png, url: SOURCE});
		getAspsps = jest.spyOn(app.get(EnableBankingClient), 'getAspsps').mockResolvedValue([
			{
				name: 'Example Bank A/S & Épargne',
				country: 'XX',
				logoUrl: SOURCE,
				maximumConsentValiditySeconds: 86400,
			},
		]);
	});
	afterAll(() => jest.restoreAllMocks());

	it('lists a lazy metadata reference, serves versioned original-colour artwork with private caching, and keeps a shown logo without the provider', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [{bankName: 'Example Bank A/S & Épargne', bankCountry: 'XX', accounts: [{}]}],
		});
		const list = await agent.get('/bank-connections/aspsps').expect(200);
		expect(list.body[0].logo).toEqual({metadataUrl: METADATA});
		expect(fetchImage).not.toHaveBeenCalled();
		const connections = await agent.get('/bank-connections').expect(200);
		expect(connections.body.find((item: {id: string}) => item.id === bankData[0].connectionId).logo).toEqual({
			metadataUrl: METADATA,
		});
		const metadata = await agent.get(METADATA).expect(200);
		expect(metadata.headers['cache-control']).toBe('private, max-age=86400');
		expect(metadata.body).toEqual({url: expect.stringMatching(/\/colour-v2\/[0-9a-f]{64}$/)});
		const image = await agent
			.get(metadata.body.url)
			.expect(200)
			.expect('Content-Type', /image\/png/);
		expect(image.headers['cache-control']).toBe('private, max-age=31536000, immutable');
		expect(image.headers['cross-origin-resource-policy']).toBe('same-site');
		expect((await sharp(image.body).metadata()).width).toBe(40);
		expect([...(await sharp(image.body).raw().toBuffer()).subarray(0, 4)]).toEqual([0, 20, 90, 255]);
		await agent.get(METADATA).expect(200);
		expect(fetchImage).toHaveBeenCalledTimes(1);
		expect(getAspsps.mock.calls.map(([country]) => country)).toEqual([undefined, 'XX']);
		await forgetCachedLogos();
		getAspsps.mockRejectedValue(new Error('provider down'));
		expect((await agent.get(METADATA).expect(200)).body).toEqual(metadata.body);
		expect((await agent.get(metadata.body.url).expect(200)).body).toEqual(image.body);
		expect(getAspsps).toHaveBeenCalledTimes(2);
		expect(fetchImage).toHaveBeenCalledTimes(1);
		const bad = await agent.get(metadata.body.url.replace(/[0-9a-f]{64}/, 'f'.repeat(64))).expect(404);
		expect(bad.headers['cache-control']).toBeUndefined();
		const unknown = await agent.get(metadata.body.url.replace('colour-v2', 'colour-v99')).expect(404);
		expect(unknown.headers['cache-control']).toBeUndefined();
	});

	it('checks a stored logo once a day in the background, keeps it when the check fails, and takes over a changed one', async () => {
		const {agent} = await createOwner();
		const source = SOURCE + 'daily';
		let artwork: Buffer | null = await logoPng('#00145a');
		const otherSources = fetchImage.getMockImplementation() as (url: string) => Promise<unknown>;
		fetchImage.mockImplementation(async (url: string) => {
			if (url !== source) return otherSources(url);
			if (!artwork) throw new Error('image host down');
			return {bytes: artwork, url};
		});
		const checks = () => fetchImage.mock.calls.filter(([url]) => url === source).length;
		getAspsps.mockResolvedValue([
			{name: 'Daily Bank', country: 'XX', logoUrl: source, maximumConsentValiditySeconds: 86400},
		]);
		const metadataUrl = `/bank-connections/aspsps/logos/XX/${Buffer.from('Daily Bank').toString('base64url')}`;
		const logoUrl = async () => (await agent.get(metadataUrl).expect(200)).body.url as string;
		const pixels = async (url: string) => {
			const {body} = await agent.get(url).expect(200);
			return [...(await sharp(body).raw().toBuffer()).subarray(0, 3)];
		};
		const letADayPass = async () => {
			await forgetCachedLogos();
			await app
				.get(DataSource)
				.query(`UPDATE "bank_logos" SET "checkedAt" = now() - interval '25 hours' WHERE "name" = 'Daily Bank'`);
		};
		await forgetCachedLogos();
		const first = await logoUrl();

		artwork = null;
		await letADayPass();
		expect(await logoUrl()).toBe(first);
		await waitFor(
			async () => checks(),
			(count) => count === 2,
		);
		expect(await logoUrl()).toBe(first);
		expect(await pixels(first)).toEqual([0, 20, 90]);
		expect(checks()).toBe(2);

		artwork = await logoPng('#7a0014');
		await letADayPass();
		expect(await logoUrl()).toBe(first);
		const changed = await waitFor(logoUrl, (url) => url !== first);
		expect(await pixels(changed)).toEqual([122, 0, 20]);
		expect(await pixels(first)).toEqual([0, 20, 90]);
	});

	it('refuses missing or undecodable logos without immutable error caching', async () => {
		const {agent} = await createOwner();
		await app.get<Redis>(REDIS).del('banking:aspsp-catalog:XX');
		getAspsps.mockResolvedValueOnce([
			{name: 'Invalid', country: 'XX', logoUrl: SOURCE + 'invalid', maximumConsentValiditySeconds: 86400},
		]);
		fetchImage.mockResolvedValueOnce({bytes: Buffer.from('not an image'), url: SOURCE + 'invalid'});
		const invalid = await agent.get('/bank-connections/aspsps/logos/XX/SW52YWxpZA').expect(404);
		expect(invalid.headers['cache-control']).toBeUndefined();
		const missing = await agent.get('/bank-connections/aspsps/logos/XX/TWlzc2luZw').expect(404);
		expect(missing.headers['cache-control']).toBeUndefined();
		expect(missing.body).toEqual({
			statusCode: 404,
			code: 'bank_logo_not_found',
			message: BANK_LOGO_ERROR_MESSAGES.bank_logo_not_found,
		});
		await agent.get('/bank-connections/aspsps/logos/XX/AA').expect(404);
	});

	describe('the cache of converted logos', () => {
		const PREFIX = 'logo-cache-test:';
		const INDEX = `${PREFIX}index`;
		let redis: Redis;
		beforeEach(async () => {
			redis = app.get<Redis>(REDIS);
			await redis.del(...(await redis.keys(`${PREFIX}*`)), INDEX);
		});

		it('makes an image once for concurrent requests, and again after a cache failure', async () => {
			const cache = new LogoCache(redis);
			const create = jest.fn(() => Promise.resolve(Buffer.from('image')));
			const read = () => cache.getOrCreate(PREFIX, 'shared', create);

			const images = await Promise.all(Array.from({length: 8}, read));
			for (const image of [...images, await read()]) expect(image).toEqual(Buffer.from('image'));
			expect(create).toHaveBeenCalledTimes(1);
			expect(await redis.ttl(`${PREFIX}shared`)).toBeGreaterThan(0);
			expect(await redis.ttl(`${PREFIX}shared`)).toBeLessThanOrEqual(7 * 24 * 60 * 60);

			for (const operation of ['getBuffer', 'eval'] as const) {
				await redis.del(`${PREFIX}shared`);
				const fault = jest
					.spyOn(redis, operation)
					.mockRejectedValueOnce(new Error('Synthetic cache failure') as never);
				try {
					await expect(read()).rejects.toThrow('Synthetic cache failure');
					expect(await read()).toEqual(Buffer.from('image'));
				} finally {
					fault.mockRestore();
				}
			}
		});

		it('keeps at most 256 images, dropping the oldest', async () => {
			const full = Array.from({length: 256}, (_, index) => `${PREFIX}${index}`);
			const fill = redis.multi();
			for (const [index, key] of full.entries()) fill.set(key, 'image', 'EX', 60).zadd(INDEX, index, key);
			await fill.exec();

			await new LogoCache(redis).getOrCreate(PREFIX, 'newest', () => Promise.resolve(Buffer.from('image')));

			expect(await redis.zcard(INDEX)).toBe(256);
			expect(await redis.exists(full[0])).toBe(0);
			expect(await redis.exists(full[1], `${PREFIX}newest`)).toBe(2);
			expect(await redis.ttl(INDEX)).toBeGreaterThan(0);
		});
	});

	async function forgetCachedLogos(): Promise<void> {
		const redis = app.get<Redis>(REDIS);
		const keys = [...(await redis.keys('bank-logo:*')), 'banking:aspsp-catalog:XX'];
		await redis.del(...keys);
	}
});
