import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransaction} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import {
	CHECK_MERCHANT_SITES_JOB,
	FETCH_MERCHANT_LOGO_JOB,
	MERCHANT_LOGO_QUEUE,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {gradientPicture} from '../../fixtures/gradient-picture.fixture';
import {EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {
	DAY_MS,
	FAVICON_SERVICE,
	LOGO_DEV_ASSET,
	type MerchantSources,
	mockMerchantSources,
} from '../../utils/merchant-sources';
import {storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableMerchantLogosE2e();

describe('Merchant logos', () => {
	jest.setTimeout(30_000);

	let merchants: Repository<Merchant>;
	let logos: Repository<MerchantLogo>;
	let sources: MerchantSources;

	beforeAll(async () => {
		merchants = getApp().get(getRepositoryToken(Merchant));
		logos = getApp().get(getRepositoryToken(MerchantLogo));
		sources = await mockMerchantSources();
	});

	beforeEach(() => sources.reset());

	afterAll(() => jest.restoreAllMocks());

	async function detailOf(agent: TestAgent, id: string): Promise<BankTransaction> {
		return (await agent.get(`/bank-transactions/${id}`).expect(200)).body as BankTransaction;
	}

	async function logoUrlOf(agent: TestAgent, id: string): Promise<string> {
		const {merchantLogoUrl} = await waitFor(
			() => detailOf(agent, id),
			(row) => row.merchantLogoUrl !== null,
		);
		return merchantLogoUrl!;
	}

	it('shows a synced merchant’s official logo on its purchases and refunds, and none on people and own transfers', async () => {
		expect(getApp().get(ConfigurationService).get('MERCHANT_LOGOS_ENABLED')).toBe(true);
		const owner = await createOwner();
		const {connectionId, ids} = await storeNamedRows(
			owner.agent,
			{
				purchase: bankRow('2026-10-01', '-12.40', {
					description: 'BEA, Betaalpas Example Shop 01,PAS123 NR:XX000, 01.10.26/12:00 Example City',
					transactionType: 'CARD_PAYMENT',
				}),
				refund: bankRow('2026-10-03', '12.40', {
					description: 'BEA, Betaalpas Example Shop 02,PAS123 NR:XX001, 03.10.26/12:00 Example City',
					transactionType: 'REFUND',
				}),
				person: bankRow('2026-10-04', '-20.00', {
					counterpartyName: 'Jane Example',
					transactionType: 'TRANSFER',
				}),
				ownTransfer: bankRow('2026-10-05', '-50.00', {
					counterpartyName: 'Example Shop',
					counterpartyIban: EXAMPLE_IBAN,
					transactionType: 'TRANSFER',
				}),
				branch: bankRow('2026-10-06', '-4.10', {
					description: 'BEA, Betaalpas Example Shop Station,PAS123 NR:XX005, 06.10.26/07:00 Example City',
					transactionType: 'CARD_PAYMENT',
				}),
				payment: bankRow('2026-10-07', '-15.00', {
					description: 'BEA, Betaalpas Example Pay,PAS123 NR:XX006, 07.10.26/10:00 Example City',
					transactionType: 'CARD_PAYMENT',
				}),
				personOut: bankRow('2026-10-08', '-30.00', {
					description: 'Transfer to Alex Example',
					transactionType: 'TRANSFER',
					category: 'HOUSING_AND_UTILITIES',
				}),
				personIn: bankRow('2026-10-09', '30.00', {
					description: 'Transfer from Alex Example',
					transactionType: 'TRANSFER',
				}),
				businessTransfer: bankRow('2026-10-10', '-10.00', {
					description: 'Transfer to Example Pay',
					counterpartyName: 'Example Pay',
					transactionType: 'TRANSFER',
				}),
				...Object.fromEntries(
					Array.from({length: 21}, (_, index) => [
						`shopTransfer${index}`,
						bankRow('2026-10-11', '-2.00', {
							description: 'Transfer to Example Shop',
							transactionType: 'TRANSFER',
						}),
					]),
				),
			},
			{},
			[{iban: EXAMPLE_IBAN}],
		);
		expect((await storedRow(ids.purchase)).merchantKey).toBe('EXPENSE:example shop');
		expect((await storedRow(ids.refund)).merchantKey).toBe('INCOME:example shop');
		expect(await storedRow(ids.ownTransfer)).toMatchObject({
			merchantKey: 'EXPENSE:example shop',
			ownTransferEvidence: 'IBAN',
		});

		const listed = await waitFor(
			async () =>
				(
					await owner.agent
						.get('/bank-transactions')
						.query({pagination: {pageSize: 50}})
						.expect(200)
				).body.transactions as BankTransaction[],
			(rows) =>
				[ids.purchase, ids.businessTransfer].every((id) => rows.find((row) => row.id === id)?.merchantLogoUrl),
		);
		const logoOf = (id: string) => listed.find((row) => row.id === id)!.merchantLogoUrl;
		const logoUrl = logoOf(ids.purchase)!;
		expect(logoUrl).toMatch(/^\/merchant-logos\/[0-9a-f-]{36}\/[0-9a-f]{64}$/);
		expect(logoOf(ids.refund)).toBe(logoUrl);
		expect(logoOf(ids.branch)).toBe(logoUrl);
		for (const id of [ids.person, ids.personOut, ids.personIn, ids.ownTransfer]) expect(logoOf(id)).toBeNull();
		expect(await storedRow(ids.personOut)).toMatchObject({category: 'HOUSING_AND_UTILITIES', categorySource: 'AI'});
		const paymentLogo = logoOf(ids.payment);
		expect(paymentLogo).toMatch(/^\/merchant-logos\//);
		expect(paymentLogo).not.toBe(logoUrl);
		expect(logoOf(ids.businessTransfer)).toBe(paymentLogo);

		expect((await detailOf(owner.agent, ids.purchase)).merchantLogoUrl).toBe(logoUrl);
		const connectionRows = await owner.agent
			.get(`/bank-connections/${connectionId}/transactions`)
			.query({limit: 50})
			.expect(200);
		expect(connectionRows.body.transactions).toEqual(
			expect.arrayContaining([expect.objectContaining({id: ids.purchase, merchantLogoUrl: logoUrl})]),
		);

		expect(sources.identify).toHaveBeenCalledTimes(1);
		const [sent] = sources.identify.mock.calls[0];
		expect(JSON.stringify(sent)).not.toContain('Alex Example');
		expect(JSON.stringify(sent)).not.toMatch(/12\.40|PAS123|XX000/);
		expect(sent).toEqual(
			expect.arrayContaining([
				expect.objectContaining({name: 'Example Shop 02', location: 'Example City', direction: 'INCOME'}),
				expect.objectContaining({name: 'Jane Example', location: null}),
				expect.objectContaining({name: 'Example Pay', direction: 'EXPENSE'}),
			]),
		);
		const found = await merchants.findBy({accountId: owner.id});
		expect(found).toHaveLength(5);
		expect(found).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					key: 'example shop',
					status: 'IDENTIFIED',
					kind: 'BUSINESS',
					brand: 'Example Shop',
				}),
				expect.objectContaining({key: 'jane example', status: 'NONE', kind: 'PERSON', logoId: null}),
				expect.objectContaining({key: 'alex example', status: 'NONE', kind: null, logoId: null, attempts: 0}),
				expect.objectContaining({
					key: 'example shop station',
					status: 'IDENTIFIED',
					kind: 'BUSINESS',
					logoId: null,
				}),
				expect.objectContaining({
					key: 'example pay',
					status: 'IDENTIFIED',
					kind: 'PAYMENT_SERVICE',
					brand: 'Example Pay',
				}),
			]),
		);
		expect(await logos.findOneByOrFail({domain: 'shop.example.test'})).toMatchObject({
			sourceUrl: `${LOGO_DEV_ASSET}shop`,
			sourceSize: 512,
			homepageLoaded: true,
		});
		expect(await logos.findOneByOrFail({domain: 'pay.example.test'})).toMatchObject({
			sourceUrl: 'https://pay.example.test/favicon.ico',
			sourceSize: 180,
		});
	});

	it('identifies after a sync only the merchants of the rows that sync wrote', async () => {
		const {id, agent} = await createOwner();
		const card = (description: string) => ({
			accounts: [
				{
					transactions: [
						bankRow('2026-10-12', '-3.00', {description, transactionType: 'CARD_PAYMENT' as const}),
					],
				},
			],
		});
		const config = getApp().get(ConfigService);
		config.set('MERCHANT_LOGOS_CACHED_ONLY', true);
		try {
			await storeBankData(agent, card('Example Florist'));
		} finally {
			config.set('MERCHANT_LOGOS_CACHED_ONLY', false);
		}
		await storeBankData(agent, card('Example Bakery'));

		const added = await waitFor(
			() => merchants.findBy({accountId: id}),
			(rows) => rows.length > 0 && rows.every(({status}) => status !== 'PENDING'),
		);
		expect(added).toEqual([expect.objectContaining({key: 'example bakery', status: 'NONE', kind: 'UNCLEAR'})]);
	});

	it('keeps a stored logo when a refresh finds nothing sharper, and shows the new one once it does', async () => {
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			purchase: bankRow('2026-10-01', '-12.40', {
				description: 'Example Renewal',
				transactionType: 'CARD_PAYMENT',
			}),
		});
		await logoUrlOf(agent, ids.purchase);
		const logo = await logos.findOneByOrFail({domain: 'renewal.example.test'});
		const refresh = async () => {
			await logos.update(logo.id, {retryAfter: new Date()});
			await runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId: logo.id}});
			return logos.findOneByOrFail({id: logo.id});
		};
		sources.outages.hosts.add('renewal.example.test');
		sources.outages.logoDevAnswers.set('renewal.example.test', {status: 'later', retryAfterMs: 7 * DAY_MS});

		const kept = await refresh();

		expect(kept).toMatchObject({
			status: 'READY',
			version: logo.version,
			siteNames: ['Example Renewal | Groceries'],
			attempts: 1,
		});
		expect(kept.retryAfter!.getTime() - kept.fetchedAt!.getTime()).toBe(7 * DAY_MS);

		const url = `${LOGO_DEV_ASSET}renewal-new?format=png&size=256`;
		sources.outages.logoDevAnswers.set('renewal.example.test', {status: 'found', url, size: 256});
		expect(await refresh()).toMatchObject({
			status: 'READY',
			version: logo.version,
			sourceUrl: `${LOGO_DEV_ASSET}renewal`,
			attempts: 2,
		});

		sources.outages.logoDevAnswers.set('renewal.example.test', {status: 'found', url, size: 512});
		const renewed = await refresh();
		expect(renewed).toMatchObject({
			status: 'READY',
			sourceUrl: `${LOGO_DEV_ASSET}renewal-new`,
			homepageLoaded: true,
			siteNames: ['Example Renewal | Groceries'],
			attempts: 0,
		});
		expect(renewed.version).not.toBe(logo.version);
		expect((await detailOf(agent, ids.purchase)).merchantLogoUrl).toBe(
			`/merchant-logos/${logo.id}/${renewed.version}`,
		);
	});

	it('stops showing a stored advert picture when its refresh finds no logo', async () => {
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			purchase: bankRow('2026-10-01', '-12.40', {
				description: 'Example Renewal',
				transactionType: 'CARD_PAYMENT',
			}),
		});
		await logoUrlOf(agent, ids.purchase);
		const logo = await logos.findOneByOrFail({domain: 'renewal.example.test'});
		await logos.update(logo.id, {image: await gradientPicture(1200, 600), sourceSize: 600, retryAfter: new Date()});
		sources.outages.hosts.add('renewal.example.test');
		sources.outages.logoDevAnswers.set('renewal.example.test', {status: 'none'});

		await runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId: logo.id}});

		expect((await detailOf(agent, ids.purchase)).merchantLogoUrl).toBeNull();
		expect(await logos.findOneByOrFail({id: logo.id})).toMatchObject({status: 'PENDING', attempts: 1});
	});

	it('hides a stored logo once its homepage’s script leads to a domain sale page, and keeps it while the script leads to the site’s own page', async () => {
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			purchase: bankRow('2026-10-01', '-12.40', {description: 'Example Moved', transactionType: 'CARD_PAYMENT'}),
		});
		expect(await logoUrlOf(agent, ids.purchase)).toMatch(/^\/merchant-logos\//);
		const logo = await logos.findOneByOrFail({domain: 'moved.example.test'});
		expect(logo).toMatchObject({status: 'READY', homepageLoaded: true});

		sources.outages.redirects.set(
			'https://moved.example.test/start',
			'https://forsale.example.test/forsale/moved.example.test?source=start',
		);
		sources.findLogo.mockClear();
		await logos.update(logo.id, {retryAfter: new Date()});
		await runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId: logo.id}});

		expect((await detailOf(agent, ids.purchase)).merchantLogoUrl).toBeNull();
		expect(await logos.findOneByOrFail({id: logo.id})).toMatchObject({status: 'MISSING', attempts: 0});
		expect(sources.findLogo).not.toHaveBeenCalled();
	});

	it('asks about each site that does not settle whose it is, and shows only the logos the answer confirms', async () => {
		const {id, agent} = await createOwner();
		sources.outages.hosts.add('exampleshop.test');
		sources.outages.homepages.add('walled.example.test');
		sources.verdicts.set('Example Tearoom', 'SAME').set('Other Example Shop', 'DIFFERENT');
		const {ids} = await storeNamedRows(agent, {
			unrelated: bankRow('2026-10-02', '-8.00', {
				description: 'BEA, Betaalpas Other Example Shop,PAS123 NR:XX002, 02.10.26/09:00 Example City',
				transactionType: 'CARD_PAYMENT',
			}),
			guessed: bankRow('2026-10-03', '-9.00', {
				description: 'BEA, Betaalpas Exampleshop,PAS123 NR:XX004, 03.10.26/09:00 Example City',
				transactionType: 'CARD_PAYMENT',
			}),
			walled: bankRow('2026-10-04', '-6.00', {
				description: 'BEA, Betaalpas Walled Example,PAS123 NR:XX007, 04.10.26/09:00 Example City',
				transactionType: 'CARD_PAYMENT',
			}),
			tearoom: bankRow('2026-10-06', '-5.00', {
				description: 'BEA, Betaalpas Example Tearoom,PAS123 NR:XX009, 06.10.26/09:00 Example City',
				transactionType: 'CARD_PAYMENT',
			}),
			deep: bankRow('2026-10-05', '-7.00', {
				description: 'BEA, Betaalpas Deep Example,PAS123 NR:XX008, 05.10.26/09:00 Example City',
				transactionType: 'CARD_PAYMENT',
			}),
		});

		for (const id of [ids.walled, ids.tearoom]) expect(await logoUrlOf(agent, id)).toMatch(/^\/merchant-logos\//);
		await waitFor(
			() => logos.findOneBy({domain: 'other.example.test'}),
			(logo) => logo?.status === 'READY',
		);
		const guessedLogo = await waitFor(
			() => logos.findOneBy({domain: 'exampleshop.test'}),
			(logo) => logo?.status === 'READY',
		);

		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		const asked = sources.checkSites.mock.calls.flatMap(([inputs, askedFor]) => {
			expect(askedFor).toBe(id);
			return inputs.map(({correlationId: _merchant, ...input}) => input);
		});
		expect(asked.sort((a, b) => a.brand.localeCompare(b.brand))).toEqual([
			{
				name: 'Example Tearoom',
				brand: 'Example Tearoom',
				domain: 'exampletearoom.test',
				place: 'Example City',
				site: {names: ['Become a franchisee'], description: null, language: null},
			},
			{
				name: 'Exampleshop',
				brand: 'Exampleshop',
				domain: 'exampleshop.test',
				place: 'Example City',
				site: {names: [], description: null, language: null},
			},
			{
				name: 'Other Example Shop',
				brand: 'Other Example Shop',
				domain: 'other.example.test',
				place: 'Example City',
				site: {names: ['Unrelated Business'], description: 'Rolled steel for industry', language: 'de'},
			},
		]);
		expect((await detailOf(agent, ids.unrelated)).merchantLogoUrl).toBeNull();
		expect(sources.fetch).toHaveBeenCalledWith('https://other.example.test/', expect.anything());
		expect(await logos.findOneByOrFail({domain: 'walled.example.test'})).toMatchObject({
			homepageLoaded: false,
			sourceUrl: 'https://walled.example.test/apple-touch-icon.png',
			sourceSize: 180,
		});
		expect(guessedLogo).toMatchObject({
			homepageLoaded: false,
			siteNames: [],
			sourceUrl: `${FAVICON_SERVICE}exampleshop.test.ico`,
		});
		expect(guessedLogo!.retryAfter!.getTime() - guessedLogo!.fetchedAt!.getTime()).toBe(DAY_MS);
		expect((await detailOf(agent, ids.guessed)).merchantLogoUrl).toBeNull();

		expect(await merchants.findOneByOrFail({accountId: id, key: 'deep example'})).toMatchObject({
			status: 'IDENTIFIED',
			brand: 'Deep Example',
			domain: null,
			domainConfident: false,
			logoId: null,
		});
		expect(await logos.countBy({domain: 'example-shop-example-pay.deep.example.test'})).toBe(0);
		expect(requestedAddresses().filter((value) => value.includes('deep.example.test'))).toEqual([]);
		expect((await detailOf(agent, ids.deep)).merchantLogoUrl).toBeNull();
	});

	it('asks about a site again only when its words change, and shows the earlier answer until the new one arrives', async () => {
		const {id, agent} = await createOwner();
		const page = (description: string) =>
			sources.setPage(
				'https://mill.example.test/',
				`<html lang="en"><title>Example Mill</title><meta property="og:description" content="${description}">`,
			);
		page('Flour and bread');
		sources.verdicts.set('Example Mill', 'SAME');
		const {ids} = await storeNamedRows(agent, {
			purchase: bankRow('2026-10-01', '-12.40', {description: 'Example Mill', transactionType: 'CARD_PAYMENT'}),
		});
		const shownUrl = await logoUrlOf(agent, ids.purchase);
		const logo = await logos.findOneByOrFail({domain: 'mill.example.test'});
		const merchant = () => merchants.findOneByOrFail({accountId: id, key: 'example mill'});
		const refresh = async () => {
			await logos.update(logo.id, {retryAfter: new Date()});
			await runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId: logo.id}});
			await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
			return (await detailOf(agent, ids.purchase)).merchantLogoUrl;
		};
		const reconcile = async () => {
			await runJob({queue: MERCHANT_LOGO_QUEUE, job: RECONCILE_MERCHANT_LOGOS_JOB});
			await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		};
		sources.checkSites.mockClear();

		expect(await refresh()).toBe(shownUrl);
		await reconcile();
		expect(sources.checkSites).not.toHaveBeenCalled();

		page('Rolled steel for industry');
		sources.verdicts.set('Example Mill', 'DIFFERENT');
		sources.outages.siteChecks = new BankTransactionCategorizationUnavailableError();
		expect(await refresh()).toBe(shownUrl);
		expect(sources.checkSites).toHaveBeenCalledTimes(1);
		expect(await merchant()).toMatchObject({attempts: 0, retryAfter: null});

		sources.outages.siteChecks = new BankTransactionCategorizationProviderError('unusable answer', true);
		await reconcile();
		expect(await merchant()).toMatchObject({siteVerdict: 'SAME', attempts: 1});
		expect((await merchant()).retryAfter!.getTime()).toBeGreaterThan(Date.now() + DAY_MS / 2);
		await reconcile();
		expect(sources.checkSites).toHaveBeenCalledTimes(2);

		sources.outages.siteChecks = null;
		await merchants.update({accountId: id}, {retryAfter: new Date()});
		await reconcile();
		expect((await detailOf(agent, ids.purchase)).merchantLogoUrl).toBeNull();
		expect(await merchant()).toMatchObject({siteVerdict: 'DIFFERENT', attempts: 0, retryAfter: null});

		page('Bricks and tiles');
		sources.outages.logoDevAnswers.set('mill.example.test', {status: 'none'});
		sources.outages.siteChecks = new BankTransactionCategorizationProviderError('unusable answer', true);
		await merchants.update({accountId: id}, {attempts: 2});
		await refresh();
		await reconcile();
		expect(sources.checkSites).toHaveBeenCalledTimes(4);
		expect(await merchant()).toMatchObject({siteVerdict: 'DIFFERENT', attempts: 0, retryAfter: null});

		sources.outages.siteChecks = null;
		sources.verdicts.set('Example Mill', 'SAME');
		const {agent: other} = await createOwner();
		const {ids: otherIds} = await storeNamedRows(other, {
			purchase: bankRow('2026-10-01', '-9.00', {description: 'Example Mill', transactionType: 'CARD_PAYMENT'}),
		});
		expect(await logoUrlOf(other, otherIds.purchase)).toBe(shownUrl);
	});

	it('asks about the site of a merchant without payments once a payment to it arrives', async () => {
		const {id: accountId, agent} = await createOwner();
		const logo = await logos.save(
			logos.create({
				domain: 'returning.example.test',
				status: 'READY',
				version: 'a'.repeat(64),
				siteTextVersion: 'read',
				retryAfter: new Date(Date.now() + DAY_MS),
			}),
		);
		await merchants.save({
			accountId,
			key: 'example returning',
			status: 'IDENTIFIED',
			brand: 'Example Returning',
			domain: logo.domain,
			logoId: logo.id,
		});
		sources.verdicts.set('Example Returning', 'SAME');
		const check = () => runJob({queue: MERCHANT_LOGO_QUEUE, job: CHECK_MERCHANT_SITES_JOB, data: {accountId}});

		await check();
		expect(sources.checkSites).not.toHaveBeenCalled();

		const {ids} = await storeNamedRows(agent, {
			purchase: bankRow('2026-10-01', '-9.00', {
				description: 'Example Returning',
				transactionType: 'CARD_PAYMENT',
			}),
		});
		await check();
		expect((await detailOf(agent, ids.purchase)).merchantLogoUrl).toBe(
			`/merchant-logos/${logo.id}/${logo.version}`,
		);
	});

	it('gives up on a stored logo whose domain is not one a merchant may name, without requesting it', async () => {
		const stored = await logos.save(logos.create({domain: 'a.b.example.test'}));

		await runJob({queue: MERCHANT_LOGO_QUEUE, job: FETCH_MERCHANT_LOGO_JOB, data: {logoId: stored.id}});

		expect(await logos.findOneByOrFail({id: stored.id})).toMatchObject({status: 'MISSING', retryAfter: null});
		expect(requestedAddresses().filter((value) => value.includes('a.b.example.test'))).toEqual([]);
	});

	it('tries the page icons and the favicon service when logo.dev has an advert picture or nothing, and waits for the retry time', async () => {
		const {agent} = await createOwner();
		sources.outages.logoDevAnswers.set('touch.example.test', {
			status: 'found',
			url: `${LOGO_DEV_ASSET}advert?format=png&size=256`,
			size: 600,
		});
		const {ids} = await storeNamedRows(agent, {
			touch: bankRow('2026-10-02', '-8.00', {description: 'Example Touch', transactionType: 'CARD_PAYMENT'}),
			plain: bankRow('2026-10-03', '-9.00', {description: 'Example Plain', transactionType: 'CARD_PAYMENT'}),
		});
		const lookups = () => sources.findLogo.mock.calls.map(([domain]) => domain).sort();

		await logoUrlOf(agent, ids.touch);
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		const found = await logos.findOneByOrFail({domain: 'touch.example.test'});
		expect(found).toMatchObject({
			status: 'READY',
			sourceUrl: 'https://touch.example.test/touch.png',
			homepageLoaded: true,
		});
		expect(found.retryAfter!.getTime() - found.fetchedAt!.getTime()).toBe(180 * DAY_MS);
		const missed = await logos.findOneByOrFail({domain: 'plain.example.test'});
		expect(missed).toMatchObject({status: 'PENDING', attempts: 1});
		expect(missed.retryAfter!.getTime() - missed.fetchedAt!.getTime()).toBe(DAY_MS);
		expect(sources.fetch).toHaveBeenCalledWith(`${FAVICON_SERVICE}plain.example.test.ico`, expect.anything());
		expect(lookups()).toEqual(['plain.example.test', 'touch.example.test']);

		await runJob({queue: MERCHANT_LOGO_QUEUE, job: RECONCILE_MERCHANT_LOGOS_JOB});
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		expect(lookups()).toEqual(['plain.example.test', 'touch.example.test']);
		expect(await logos.findOneByOrFail({id: missed.id})).toEqual(missed);
	});

	function requestedAddresses(): string[] {
		return [...sources.fetch.mock.calls, ...sources.findLogo.mock.calls].map(([value]) => String(value));
	}
});
