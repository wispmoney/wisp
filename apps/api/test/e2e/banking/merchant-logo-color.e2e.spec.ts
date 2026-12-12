import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {MerchantRanking} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {Server} from 'node:net';
import sharp from 'sharp';
import {DataSource, Repository} from 'typeorm';

import {AddMerchantLogoColor20261214090000} from '@core/database/migrations/20261214090000-add-merchant-logo-color';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {tableFingerprinter} from '../../utils/table-fingerprints';
import {waitFor} from '../../utils/wait-utils';

enableMerchantLogosE2e();

const OCTOBER = {interval: 'month', period: '2026-10-01', asOf: '2026-10-18'};

/** A 128px field with a mark of `size` pixels in its middle. */
async function artwork(background: string, mark?: {colour: string; size: number}): Promise<Buffer> {
	const field = sharp({create: {width: 128, height: 128, channels: 4, background}});
	if (mark) {
		const {colour, size} = mark;
		const input = await sharp({create: {width: size, height: size, channels: 4, background: colour}})
			.png()
			.toBuffer();
		field.composite([{input}]);
	}
	return field.png().toBuffer();
}

/** Pixels on a mark's edge blend with what is behind it, so its colour can come out slightly off. */
function expectNear(colour: string | null, expected: string): void {
	const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
	expect(colour).toMatch(/^#[0-9a-f]{6}$/);
	const actual = channels(colour!);
	const off = channels(expected).map((channel, index) => Math.abs(channel - actual[index]));
	expect(Math.max(...off)).toBeLessThanOrEqual(12);
}

describe('Merchant logo colours', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let fixtures: BankingFixtures;
	let logos: Repository<MerchantLogo>;
	let outside: jest.SpyInstance[];
	/** The icon each site serves, by the hostname's first label. */
	const icons = new Map<string, Buffer>();

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		logos = app.get(getRepositoryToken(MerchantLogo));
		// Every merchant is a business with a site of its own: "Example Red" at red.example.test.
		const identify = jest.spyOn(app.get(ClaudeBankTransactionCategorizationProvider), 'identifyMerchants');
		identify.mockImplementation(async (inputs) =>
			inputs.map(({correlationId, name}) => ({
				correlationId,
				kind: 'BUSINESS' as const,
				brand: name,
				company: name,
				domain: `${name.split(' ').at(-1)!.toLowerCase()}.example.test`,
				domainConfident: true,
			})),
		);
		const logoDev = jest.spyOn(app.get(LogoDevClient), 'findLogo').mockResolvedValue({status: 'none'});
		const fetch = jest.spyOn(app.get(MerchantSiteFetcher), 'fetch').mockImplementation(async (url: string) => {
			const {hostname, pathname} = new URL(url);
			const label = hostname.split('.')[0];
			const icon = icons.get(label);
			if (icon && pathname === '/') return {url, bytes: Buffer.from(`<title>Example ${label}</title>`)};
			if (icon && pathname === '/apple-touch-icon.png') return {url, bytes: icon};
			throw new Error('not found');
		});
		outside = [identify, logoDev, fetch];
	});

	/** An owner who spent at "Example <label>" for each label, and their ranking by merchant name. */
	async function ownerOf(labels: readonly string[]) {
		const {owner, agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: OCTOBER.asOf});
		await fixtures.createTransactions(
			bankAccount,
			labels.map((label) =>
				bookedRow('2026-10-02', '-12.00', {
					counterpartyName: `Example ${label}`,
					transactionType: 'CARD_PAYMENT',
				}),
			),
		);
		const ranked = async () => {
			const {body} = await agent.get('/merchants/ranking').query(OCTOBER).expect(200);
			return new Map(
				(body as MerchantRanking).merchants.map((merchant) => [
					merchant.name.split(' ').at(-1)!.toLowerCase(),
					merchant,
				]),
			);
		};
		return {owner, ranked};
	}

	it('ranks each merchant with the main colour of its stored logo, and none for a logo without enough colour', async () => {
		icons.set('solid', await artwork('#cc3322'));
		// A bigger black field doesn't count against the main one.
		icons.set('marked', await artwork('#101010', {colour: '#2255cc', size: 72}));
		icons.set('clear', await artwork('#00000000', {colour: '#22aa33', size: 64}));
		icons.set('grey', await artwork('#8c8c8c', {colour: '#202020', size: 64}));
		icons.set('speck', await artwork('#ffffff', {colour: '#cc3322', size: 24}));
		const {owner, ranked} = await ownerOf(['solid', 'marked', 'clear', 'grey', 'speck', 'unknown']);
		await app.get(MerchantLogoService).enqueueForOwnerSafely(owner.id);
		const merchants = await waitFor(ranked, (rows) => [...icons.keys()].every((label) => rows.get(label)?.logoUrl));

		expect(merchants.get('solid')!.logoColor).toBe('#cc3322');
		expectNear(merchants.get('marked')!.logoColor, '#2255cc');
		expectNear(merchants.get('clear')!.logoColor, '#22aa33');
		expect(merchants.get('grey')!.logoColor).toBeNull();
		expect(merchants.get('speck')!.logoColor).toBeNull();
		expect(merchants.get('unknown')).toMatchObject({logoUrl: null, logoColor: null});

		// The site's new logo brings its own colour.
		icons.set('solid', await artwork('#8833bb'));
		const {id} = await logos.findOneByOrFail({domain: 'solid.example.test'});
		await logos.update(id, {retryAfter: new Date()});
		await app.get(MerchantLogoService).fetchLogo(id);
		const replaced = (await ranked()).get('solid')!;
		expect(replaced.logoUrl).not.toBe(merchants.get('solid')!.logoUrl);
		expect(replaced.logoColor).toBe('#8833bb');
	});

	it('fills in the colours of logos stored before it on the next start, with no outside calls, writes nothing on a second one, and rolls back after use', async () => {
		const config = app.get(ConfigService);
		const service = app.get(MerchantLogoService);
		const dataSource = app.get(DataSource);
		const migrate = async (direction: 'up' | 'down') => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await new AddMerchantLogoColor20261214090000()[direction](queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		/** What a start does, with the schedulers a test run leaves out. */
		const start = async () => {
			config.set('NODE_ENV', 'development');
			config.set('MERCHANT_LOGOS_CACHED_ONLY', true);
			try {
				await service.onApplicationBootstrap();
			} finally {
				config.set('NODE_ENV', 'test');
			}
		};
		const storeImage = (domain: string, image: Buffer) =>
			dataSource.query(
				`INSERT INTO "merchant_logos" ("domain", "status", "image", "version") VALUES ($1, 'READY', $2, $3)
				ON CONFLICT ("domain") DO UPDATE SET "image" = EXCLUDED."image", "version" = EXCLUDED."version"`,
				[domain, image, createHash('sha256').update(image).digest('hex')],
			);
		// xmin changes on every write to a row.
		const rowVersions = () => dataSource.query(`SELECT "id", xmin::text FROM "merchant_logos" ORDER BY "id"`);
		const waiting = () =>
			dataSource.query(
				`SELECT "domain" FROM "merchant_logos"
				WHERE "status" = 'READY' AND "mainColorVersion" IS DISTINCT FROM "version"`,
			);

		icons.set('stored', await artwork('#cc3322'));
		icons.set('broken', await artwork('#2255cc'));
		const {owner, ranked} = await ownerOf(['stored', 'broken']);
		await service.enqueueForOwnerSafely(owner.id);
		await waitFor(ranked, (rows) => ['stored', 'broken'].every((label) => rows.get(label)?.logoUrl));

		await migrate('down');
		// An image that can't be read, and one bigger than any logo this app stores.
		await storeImage('broken.example.test', Buffer.from('not an image'));
		await storeImage(
			'huge.example.test',
			await sharp({create: {width: 4000, height: 4000, channels: 3, background: '#cc3322'}})
				.png()
				.toBuffer(),
		);
		for (let index = 0; index < 45; index++) {
			const level = index.toString(16).padStart(2, '0');
			await storeImage(`old-${index}.example.test`, await artwork(`#cc33${level}`));
		}
		const fingerprints = await tableFingerprinter(
			dataSource,
			['merchants', 'merchant_logos'],
			['mainColor', 'mainColorVersion'],
		);
		const untouched = await fingerprints();
		await migrate('up');
		await migrate('up');
		expect(await fingerprints()).toEqual(untouched);
		const before = (await ranked()).get('stored')!;
		expect(before).toMatchObject({logoUrl: expect.stringMatching(/^\/merchant-logos\//), logoColor: null});

		const calls = outside.map(({mock}) => mock.calls.length);
		try {
			await start();
			await waitFor(waiting, (rows) => rows.length === 0);
			const merchants = await ranked();
			expect(merchants.get('stored')).toEqual({...before, logoColor: '#cc3322'});
			expect(merchants.get('broken')).toMatchObject({logoUrl: expect.any(String), logoColor: null});
			expect(await logos.findOneByOrFail({domain: 'huge.example.test'})).toMatchObject({mainColor: null});
			expect(await logos.findOneByOrFail({domain: 'old-44.example.test'})).toMatchObject({mainColor: '#cc332c'});

			const versions = await rowVersions();
			await service.fillColors();
			expect(await rowVersions()).toEqual(versions);

			// The version before this one replaces an image without knowing of its colour.
			await storeImage('stored.example.test', await artwork('#8833bb'));
			expect((await ranked()).get('stored')!.logoColor).toBeNull();
			config.set('MERCHANT_LOGOS_CACHED_ONLY', false);
			await service.reconcile();
			await waitFor(waiting, (rows) => rows.length === 0);
			expect((await ranked()).get('stored')!.logoColor).toBe('#8833bb');
			expect(outside.map(({mock}) => mock.calls.length)).toEqual(calls);

			const used = await fingerprints();
			await migrate('down');
			expect(await fingerprints()).toEqual(used);
			await migrate('up');
			expect((await ranked()).get('stored')!.logoColor).toBeNull();
			await migrate('up');
			expect(await fingerprints()).toEqual(used);
		} finally {
			config.set('MERCHANT_LOGOS_CACHED_ONLY', false);
		}
	});
});
