import type {
	BankTransactionTotals,
	ReportingCurrency,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {In} from 'typeorm';

import {
	BANK_TRANSACTION_AMOUNT_CONVERSION_JOB,
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {syntheticEcbCsv} from '../../fixtures/ecb-rates.fixture';
import {syntheticFrankfurterRates} from '../../fixtures/frankfurter-rates.fixture';
import {getApp} from '../../setup/e2e.setup';
import {bankRow, createOwnerReportingIn, rowVersions} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {fxRates, haveRates} from '../../utils/fx-rates';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {lockWaits, waitFor} from '../../utils/wait-utils';

// ECB: publishes a day's rates around 16:00 Berlin time.
const NOW = new Date('2026-09-09T15:00:00.000Z');
const BEFORE_PUBLICATION = new Date('2026-09-09T08:00:00.000Z');

const ECB_ORIGIN = 'https://data-api.ecb.europa.eu';
const FRANKFURTER_ORIGIN = 'https://api.frankfurter.dev';
const ECB_PATH = /\/D\.([A-Z]{3})\./;
const WITHOUT_ECB_RATE = 'CHF';
const AT_THE_DOLLAR_RATE = ['AUD', 'CAD', 'NZD'];

const UNCONVERTED = {amountInBaseCurrency: null, baseAmountMethod: null, baseAmountRateDate: null};
const same = (amountInBaseCurrency: string) => ({
	amountInBaseCurrency,
	baseAmountMethod: 'SAME',
	baseAmountRateDate: null,
});
const ecb = (amountInBaseCurrency: string, baseAmountRateDate: string) => ({
	amountInBaseCurrency,
	baseAmountMethod: 'ECB',
	baseAmountRateDate,
});
const frankfurter = (amountInBaseCurrency: string, baseAmountRateDate: string) => ({
	amountInBaseCurrency,
	baseAmountMethod: 'FRANKFURTER',
	baseAmountRateDate,
});

async function convertAt(now: Date): Promise<void> {
	jest.useFakeTimers({
		now,
		advanceTimers: true,
		doNotFake: [
			'clearImmediate',
			'clearInterval',
			'clearTimeout',
			'hrtime',
			'nextTick',
			'performance',
			'queueMicrotask',
			'setImmediate',
			'setInterval',
			'setTimeout',
		],
	});
	try {
		await runJob({
			queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
			job: BANK_TRANSACTION_AMOUNT_CONVERSION_JOB,
		});
	} finally {
		jest.useRealTimers();
	}
}

async function stored(...ids: string[]) {
	const rows = await bankingRepositories().transactionRows.findBy({id: In(ids)});
	return ids.map((id) => {
		const {amountInBaseCurrency, baseAmountMethod, baseAmountRateDate} = rows.find((row) => row.id === id)!;
		return {amountInBaseCurrency, baseAmountMethod, baseAmountRateDate};
	});
}

async function createRows(
	reportingCurrency: string,
	account: Omit<TestBankAccountInput, 'transactions'>,
	...transactions: TestBankTransactionInput[]
): Promise<string[]> {
	const {bankData} = await createOwnerReportingIn(reportingCurrency, [{accounts: [{...account, transactions}]}]);
	return bankData[0].bankAccounts[0].transactionIds;
}

describe('Amount conversion', () => {
	const network = globalThis.fetch;
	let ecbRequests: Array<{currency: string; from: string; to: string}>;
	let publishedThrough: string | null;
	let frankfurterUp: boolean;
	let holidays: Set<string>;
	let release: (() => void) | undefined;
	let beforeAnswer: (request: {currency: string; from: string}) => Promise<void>;

	beforeEach(() => {
		ecbRequests = [];
		publishedThrough = '2026-09-09';
		frankfurterUp = true;
		holidays = new Set();
		beforeAnswer = () => Promise.resolve();
		jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (url.origin === FRANKFURTER_ORIGIN) return frankfurterReply(url);
			const currency = ECB_PATH.exec(url.pathname)?.[1];
			if (!currency) return network(input, init);
			if (
				url.origin !== ECB_ORIGIN ||
				url.searchParams.get('format') !== 'csvdata' ||
				new Headers(init?.headers).get('Accept') !== 'text/csv'
			)
				return new Response('Not Acceptable', {status: 406});
			const from = url.searchParams.get('startPeriod')!;
			const to = url.searchParams.get('endPeriod')!;
			ecbRequests.push({currency, from, to});
			await beforeAnswer({currency, from});
			if (!publishedThrough) return new Response('Service Unavailable', {status: 503});
			const quoted = AT_THE_DOLLAR_RATE.includes(currency) ? 'USD' : 'GBP';
			return new Response(
				syntheticEcbCsv(
					currency === WITHOUT_ECB_RATE ? currency : quoted,
					from,
					to < publishedThrough ? to : publishedThrough,
					holidays,
				),
			);
		});
	});

	afterEach(() => {
		release?.();
		jest.restoreAllMocks();
	});

	function frankfurterReply({pathname, searchParams}: URL): Response {
		if (pathname !== '/v2/rates' || searchParams.get('base') !== 'EUR')
			return new Response('Not Found', {status: 404});
		if (!frankfurterUp) return new Response('Service Unavailable', {status: 503});
		return Response.json(
			syntheticFrankfurterRates(searchParams.get('quotes')!, searchParams.get('from')!, searchParams.get('to')!),
		);
	}

	const requestsFor = (...currencies: string[]) => ecbRequests.filter(({currency}) => currencies.includes(currency));

	async function expectNothingLeftToConvert(currency: string, ids: string[]) {
		const before = await rowVersions(ids);
		ecbRequests = [];
		await convertAt(NOW);
		expect(await rowVersions(ids)).toEqual(before);
		expect(requestsFor(currency)).toEqual([]);
	}

	describe('rate refresh for account currencies', () => {
		it('fetches rates since the newest stored one for active foreign-currency accounts', async () => {
			await createOwner({bankData: [{accounts: [{currency: 'EUR'}, {currency: 'SEK'}]}]});
			await haveRates('SEK', {'2026-09-01': '1.2'});

			await convertAt(NOW);

			expect(requestsFor('SEK')).toEqual([{currency: 'SEK', from: '2026-09-01', to: '2026-09-09'}]);
			const latest = await fxRates().findOneByOrFail({currency: 'SEK', rateDate: '2026-09-09'});
			expect(latest).toMatchObject({rateToEur: '0.800000000000', provider: 'ECB'});
		});

		it('fetches a recent window for a currency without any stored rate', async () => {
			await createOwner({bankData: [{accounts: [{currency: 'NOK'}]}]});

			await convertAt(NOW);

			expect(requestsFor('NOK')).toEqual([{currency: 'NOK', from: '2026-09-02', to: '2026-09-09'}]);
		});

		it('does not fetch for up-to-date, EUR-only or inactive accounts', async () => {
			await createOwner({
				bankData: [{accounts: [{currency: 'EUR'}, {currency: 'DKK'}, {currency: 'PLN', isActive: false}]}],
			});
			await haveRates('DKK', {'2026-09-09': '1.2'});

			await convertAt(NOW);

			expect(requestsFor('EUR', 'DKK', 'PLN')).toEqual([]);
		});
	});

	describe('conversion', () => {
		it('stores exact cents with how each amount was converted', async () => {
			const {bankData} = await createOwnerReportingIn('EUR', [
				{
					accounts: [
						{
							currency: 'GBP',
							transactions: [
								bankRow('2026-09-04', '-12.34500000', {currency: 'EUR'}),
								bankRow('2026-09-04', '-10.00', {instructedAmount: '11.94', instructedCurrency: 'EUR'}),
								bankRow('2026-09-04', '-10.00'),
								bankRow('2026-09-05', '-0.01'),
								bankRow('2026-09-07', '20.00', {transactionDate: '2026-09-05'}),
								bankRow('2026-09-04', '-10.00', {currency: WITHOUT_ECB_RATE}),
							],
						},
						{currency: 'EUR', transactions: [bankRow('2026-09-04', '-1.005')]},
					],
				},
			]);

			await convertAt(NOW);

			const [gbpAccount, eurAccount] = bankData[0].bankAccounts;
			expect(await stored(...gbpAccount.transactionIds)).toEqual([
				same('-12.35'),
				{amountInBaseCurrency: '-11.94', baseAmountMethod: 'INSTRUCTED', baseAmountRateDate: null},
				ecb('-12.50', '2026-09-04'),
				ecb('-0.01', '2026-09-04'),
				ecb('25.00', '2026-09-04'),
				UNCONVERTED,
			]);
			expect(await stored(...eurAccount.transactionIds)).toEqual([same('-1.01')]);
		});

		it('leaves an amount unconverted while the newest rate is more than a week older than the row', async () => {
			const [row] = await createRows('EUR', {currency: 'HUF'}, bankRow('2026-09-04', '-10.00'));
			await haveRates('HUF', {'2026-08-25': '11.5'});
			publishedThrough = null;

			await convertAt(NOW);

			expect(requestsFor('HUF')).not.toEqual([]);
			expect(await stored(row)).toEqual([UNCONVERTED]);
		});

		it('links same-day currency exchanges once their amounts are converted', async () => {
			const exchanged = {description: 'Exchanged to CAD', category: null};
			const {bankData} = await createOwnerReportingIn('EUR', [
				{
					accounts: [
						{
							currency: 'EUR',
							transactions: [
								bankRow('2026-09-04', '-100.00', exchanged),
								bankRow('2026-09-04', '-20.00', exchanged),
							],
						},
						{
							currency: 'CAD',
							transactions: [
								bankRow('2026-09-04', '25.10', exchanged),
								bankRow('2026-09-04', '124.50', exchanged),
							],
						},
					],
				},
			]);
			const [[largeDebit, smallDebit], [smallCredit, largeCredit]] = bankData[0].bankAccounts.map(
				({transactionIds}) => transactionIds,
			);
			const counterparts = async () => {
				const rows = await bankingRepositories().transactionRows.findBy({
					id: In([largeDebit, smallDebit, smallCredit, largeCredit]),
				});
				return Object.fromEntries(rows.map((row) => [row.id, row.currencyExchangeCounterpartId]));
			};
			const linkedBySize = {
				[largeDebit]: largeCredit,
				[largeCredit]: largeDebit,
				[smallDebit]: smallCredit,
				[smallCredit]: smallDebit,
			};
			expect(await counterparts()).not.toEqual(linkedBySize);

			await convertAt(NOW);

			expect(await counterparts()).toEqual(linkedBySize);
		});

		it("converts through EUR into each owner's own base currency", async () => {
			const row = bankRow('2026-09-04', '-10.00');
			const [ownerRow] = await createRows('EUR', {currency: 'CZK'}, row);
			const [otherRow] = await createRows('AUD', {currency: 'CZK'}, row);

			await convertAt(NOW);

			expect(await stored(ownerRow, otherRow)).toEqual([
				ecb('-12.50', '2026-09-04'),
				ecb('-15.63', '2026-09-04'),
			]);
		});

		it('converts a currency the ECB does not publish at Frankfurter rates, a weekend row at the Friday one', async () => {
			const rows = [bankRow('2026-09-04', '-10.00'), bankRow('2026-09-05', '-10.00')];
			const intoEur = await createRows('EUR', {currency: 'AED'}, ...rows);
			const fromGbp = await createRows('AED', {currency: 'GBP'}, ...rows);

			await convertAt(NOW);

			expect(await stored(...intoEur)).toEqual([
				frankfurter('-2.50', '2026-09-04'),
				frankfurter('-2.50', '2026-09-04'),
			]);
			expect(await stored(...fromGbp)).toEqual([
				frankfurter('-50.00', '2026-09-04'),
				frankfurter('-50.00', '2026-09-04'),
			]);
			await expectNothingLeftToConvert('AED', [...intoEur, ...fromGbp]);
		});

		it('converts a currency the ECB stopped publishing at ECB rates up to its last one, then at Frankfurter rates', async () => {
			const ids = await createRows(
				'EUR',
				{currency: 'TWD'},
				bankRow('2020-10-30', '-10.00'),
				bankRow('2020-11-02', '-10.00'),
			);

			await convertAt(NOW);

			expect(await stored(...ids)).toEqual([ecb('-12.50', '2020-10-30'), frankfurter('-2.50', '2020-11-02')]);
		});

		it('converts ECB currencies while Frankfurter is unavailable, and the others once it is back', async () => {
			const row = bankRow('2026-09-04', '-10.00');
			const [ecbRow] = await createRows('EUR', {currency: 'NOK'}, row);
			const [otherRow] = await createRows('EUR', {currency: 'RSD'}, row);
			frankfurterUp = false;

			await convertAt(NOW);
			expect(await stored(ecbRow, otherRow)).toEqual([ecb('-12.50', '2026-09-04'), UNCONVERTED]);

			frankfurterUp = true;
			await convertAt(NOW);
			expect(await stored(otherRow)).toEqual([frankfurter('-2.50', '2026-09-04')]);
		});

		it('leaves amounts unconverted while the owner has no reporting currency', async () => {
			const {agent, bankData} = await createOwner({
				bankData: [
					{
						accounts: [
							{currency: 'TRY', transactions: [bankRow('2026-09-04', '-10.00')]},
							{currency: 'EUR'},
						],
					},
				],
			});

			await convertAt(NOW);

			expect((await agent.get('/reporting-currency').expect(200)).body).toMatchObject({currency: null});
			expect(await stored(...bankData[0].bankAccounts[0].transactionIds)).toEqual([UNCONVERTED]);
		});

		it("counts a row with the newest rate until its day's own is published, then converts it again", async () => {
			const ids = await createRows(
				'EUR',
				{currency: 'BRL'},
				bankRow('2026-09-09', '-10.00'),
				bankRow('2026-09-08', '-10.00'),
				bankRow('2026-09-05', '-10.00'),
			);
			publishedThrough = '2026-09-08';

			await convertAt(BEFORE_PUBLICATION);
			const standIn = [ecb('-12.50', '2026-09-08'), ecb('-12.50', '2026-09-08'), ecb('-12.50', '2026-09-04')];
			expect(await stored(...ids)).toEqual(standIn);

			ecbRequests = [];
			const converted = await rowVersions(ids);
			await convertAt(BEFORE_PUBLICATION);
			expect(requestsFor('BRL')).toEqual([]);
			expect(await rowVersions(ids)).toEqual(converted);

			await haveRates('BRL', {'2026-09-09': '0.5'});
			await convertAt(NOW);
			expect(await stored(...ids)).toEqual([ecb('-20.00', '2026-09-09'), ...standIn.slice(1)]);
			await expectNothingLeftToConvert('BRL', ids);
		});

		it('counts a row with the newest stored rate while ECB is unavailable', async () => {
			const [row] = await createRows('EUR', {currency: 'HKD'}, bankRow('2026-09-05', '-10.00'));
			await haveRates('HKD', {'2026-09-03': '0.8'});
			publishedThrough = null;

			await convertAt(NOW);

			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-03')]);
		});

		it('corrects a row once either of its two rates is published, whichever came first', async () => {
			const today = bankRow('2026-09-09', '-10.00');
			const [ilsRow] = await createRows('NZD', {currency: 'ILS'}, today);
			const [nzdRow] = await createRows('ILS', {currency: 'NZD'}, today);
			await haveRates('ILS', {'2026-09-09': '0.8'});
			await haveRates('NZD', {'2026-09-08': '1.25'});
			publishedThrough = null;

			await convertAt(NOW);
			const standIn = [ecb('-15.63', '2026-09-08'), ecb('-6.40', '2026-09-08')];
			expect(await stored(ilsRow, nzdRow)).toEqual(standIn);
			const converted = await rowVersions([ilsRow, nzdRow]);
			await convertAt(NOW);
			expect(await rowVersions([ilsRow, nzdRow])).toEqual(converted);

			await haveRates('NZD', {'2026-09-09': '1.5'});
			await convertAt(NOW);
			expect(await stored(ilsRow, nzdRow)).toEqual([ecb('-18.75', '2026-09-09'), ecb('-5.33', '2026-09-09')]);
			await expectNothingLeftToConvert('NZD', [ilsRow, nzdRow]);
		});

		it("corrects a stand-in once its day's rate is out, however old the row and also for an inactive account", async () => {
			const [row] = await createRows('EUR', {currency: 'KRW', isActive: false}, bankRow('2026-08-20', '-10.00'));
			await haveRates('KRW', {'2026-08-19': '0.5'});
			publishedThrough = null;
			await convertAt(NOW);
			expect(await stored(row)).toEqual([ecb('-20.00', '2026-08-19')]);

			publishedThrough = '2026-09-09';
			await convertAt(NOW);
			expect(await stored(row)).toEqual([ecb('-12.50', '2026-08-20')]);
			await expectNothingLeftToConvert('KRW', [row]);
		});

		it('uses the previous publication for an ECB holiday once a later one is out', async () => {
			const [holiday, unpublished] = await createRows(
				'EUR',
				{currency: 'MXN'},
				bankRow('2026-09-03', '-10.00'),
				bankRow('2026-09-08', '-10.00'),
			);
			await haveRates('MXN', {
				'2026-08-31': '0.8',
				'2026-09-01': '0.8',
				'2026-09-02': '0.5',
				'2026-09-04': '0.8',
				'2026-09-07': '0.8',
			});
			publishedThrough = null;

			await convertAt(NOW);
			expect(await stored(holiday, unpublished)).toEqual([
				ecb('-20.00', '2026-09-02'),
				ecb('-12.50', '2026-09-07'),
			]);
			const settled = await rowVersions([holiday]);

			await haveRates('MXN', {'2026-09-08': '0.8'});
			await convertAt(NOW);
			expect(await stored(holiday, unpublished)).toEqual([
				ecb('-20.00', '2026-09-02'),
				ecb('-12.50', '2026-09-08'),
			]);
			expect(await rowVersions([holiday])).toEqual(settled);
		});

		it('does not fetch a range that is already stored without gaps', async () => {
			const [row] = await createRows('EUR', {currency: 'SGD'}, bankRow('2026-09-01', '-10.00'));
			const weekdays = [
				...['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28'],
				...['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'],
				...['2026-09-07', '2026-09-08', '2026-09-09'],
			];
			await haveRates('SGD', Object.fromEntries(weekdays.map((rateDate) => [rateDate, '0.8'])));

			await convertAt(NOW);

			expect(requestsFor('SGD')).toEqual([]);
			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-01')]);
		});

		it('converts a holiday row in a currency the rate refresh does not cover', async () => {
			const [row] = await createRows('EUR', {currency: 'THB', isActive: false}, bankRow('2026-09-03', '-10.00'));
			holidays = new Set(['2026-09-03']);

			await convertAt(NOW);

			expect(requestsFor('THB')).toEqual([{currency: 'THB', from: '2026-08-27', to: '2026-09-09'}]);
			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-02')]);
		});

		it('fetches rates again when the stored history has a gap', async () => {
			const [row] = await createRows('EUR', {currency: 'ZAR'}, bankRow('2026-09-01', '-10.00'));
			await haveRates('ZAR', {'2026-08-14': '0.5', '2026-09-09': '0.8'});

			await convertAt(NOW);

			expect(requestsFor('ZAR')).toEqual([{currency: 'ZAR', from: '2026-08-25', to: '2026-09-08'}]);
			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-01')]);
		});

		it('reconverts amounts stored without provenance', async () => {
			const [row] = await createRows('EUR', {currency: 'PHP'}, bankRow('2026-09-04', '-10.00'));
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": every writer stores how it converted an amount, so one without it is set here.
			await bankingRepositories().transactionRows.update(row, {amountInBaseCurrency: '-11.76'});
			expect(await stored(row)).toEqual([{...UNCONVERTED, amountInBaseCurrency: '-11.76'}]);

			await convertAt(NOW);

			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-04')]);
		});

		it('leaves already converted rows untouched', async () => {
			const [row] = await createRows('EUR', {currency: 'MYR'}, bankRow('2026-09-04', '-10.00'));
			await convertAt(NOW);
			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-04')]);
			await haveRates('MYR', {'2026-09-04': '0.5'});

			await expectNothingLeftToConvert('MYR', [row]);

			expect(await stored(row)).toEqual([ecb('-12.50', '2026-09-04')]);
		});
	});

	describe('a change of reporting currency', () => {
		async function readiness(agent: TestAgent) {
			const {currency, recalculating} = (await agent.get('/reporting-currency').expect(200))
				.body as ReportingCurrency;
			const totals = (await agent.get('/bank-transactions/totals').expect(200)).body as BankTransactionTotals;
			return {currency, recalculating, totals};
		}

		async function eurOwnerWithHistoryIn(currency: string) {
			const {id, agent, bankData} = await createOwnerReportingIn('EUR', [
				{
					accounts: [
						{currency: 'EUR', transactions: [bankRow('2026-09-04', '-10.00')]},
						{
							currency,
							transactions: [
								bankRow('2026-09-04', '-10.00'),
								bankRow('2026-09-04', '20.00', {category: null}),
								bankRow('2026-09-04', '-5.00', {currency: WITHOUT_ECB_RATE, category: null}),
							],
						},
					],
				},
			]);
			const [{connectionId, bankAccounts}] = bankData;
			return {
				id,
				agent,
				connectionId,
				foreignAccountId: bankAccounts[1].id,
				ids: bankAccounts.flatMap(({transactionIds}) => transactionIds),
			};
		}

		it('finishes a change after one pass even while ECB is unavailable, and converts the rest once it is back', async () => {
			const {agent, ids} = await eurOwnerWithHistoryIn('INR');
			publishedThrough = null;

			await agent.put('/reporting-currency').send({currency: 'INR'}).expect(200);
			expect(await readiness(agent)).toMatchObject({currency: 'INR', recalculating: true});
			await convertAt(NOW);

			expect(await readiness(agent)).toMatchObject({
				currency: 'INR',
				recalculating: false,
				totals: {baseCurrency: 'INR', spending: '10.00', income: '20.00', excluded: {missingBaseAmount: 2}},
			});

			publishedThrough = '2026-09-09';
			await convertAt(NOW);

			expect(await stored(...ids)).toEqual([
				ecb('-8.00', '2026-09-04'),
				same('-10.00'),
				same('20.00'),
				UNCONVERTED,
			]);
		});

		it('keeps a sync write that races a change from leaving amounts in the old currency', async () => {
			const {id, agent, connectionId, foreignAccountId} = await eurOwnerWithHistoryIn('IDR');
			const {accountRows, connectionRows, transactionRows} = bankingRepositories();
			const bankAccount = await accountRows.findOneByOrFail({id: foreignAccountId});
			const connection = await connectionRows.findOneByOrFail({id: connectionId});
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can hold a sync open between its write and its commit.
			const writer = getApp().get(AccountHistoryWriterService);
			let commitSync!: () => void;
			const syncHolds = new Promise<void>((resolve) => (commitSync = resolve));
			release = commitSync;
			let written!: () => void;
			const rowWritten = new Promise<void>((resolve) => (written = resolve));
			const sync = writer.write(id, {}, async (write) => {
				await writer.recordBankFetch(write, {
					bankAccount,
					connection,
					transactions: [
						{
							amount: '7.00',
							currency: 'EUR',
							creditDebitIndicator: 'CRDT',
							bookingDate: '2026-09-07',
							status: 'BOOK',
						},
					],
					fetchOptions: {strategy: 'default', dateFrom: '2026-09-01'},
					succeeded: false,
					complete: false,
					fetchedThrough: '2026-09-07',
				});
				written();
				await syncHolds;
			});
			await rowWritten;

			let changed = false;
			const change = agent
				.put('/reporting-currency')
				.send({currency: 'IDR'})
				.expect(200)
				.then(() => (changed = true));
			await waitFor(
				() => lockWaits(transactionRows.manager.connection),
				(waiting) => waiting > 0,
			);
			expect(changed).toBe(false);
			commitSync();
			await Promise.all([sync, change]);

			const synced = await transactionRows.findOneByOrFail({bankAccountId: foreignAccountId, amount: '7.00'});
			expect(await stored(synced.id)).toEqual([UNCONVERTED]);
		});

		it('discards a conversion pass that started before a change', async () => {
			const {agent, ids} = await eurOwnerWithHistoryIn('CNY');
			let answerEcb!: () => void;
			const ecbAnswered = new Promise<void>((resolve) => (answerEcb = resolve));
			release = answerEcb;
			let asked!: () => void;
			const ecbAsked = new Promise<void>((resolve) => (asked = resolve));
			beforeAnswer = async ({currency, from}) => {
				if (currency !== 'CNY' || from >= '2026-09-01') return;
				asked();
				await ecbAnswered;
			};

			const pass = convertAt(NOW);
			await ecbAsked;
			await agent.put('/reporting-currency').send({currency: 'CNY'}).expect(200);
			answerEcb();
			await pass;

			expect(await stored(...ids)).toEqual([UNCONVERTED, same('-10.00'), same('20.00'), UNCONVERTED]);
			expect(await readiness(agent)).toMatchObject({currency: 'CNY', recalculating: true});

			await convertAt(NOW);
			expect(await readiness(agent)).toMatchObject({currency: 'CNY', recalculating: false});
			expect((await stored(...ids))[0]).toEqual(ecb('-8.00', '2026-09-04'));
		});
	});
});
