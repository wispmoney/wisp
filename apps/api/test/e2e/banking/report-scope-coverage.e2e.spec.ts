import type {
	ScopedBankTransactionBreakdown,
	ScopedBankTransactionCashFlow,
	ScopedBankTransactionSummary,
	ScopedBankTransactionsResponse,
	ScopedMerchantGroupPeriods,
	ScopedOneOffPurchases,
	ScopedPeriodSpending,
	ScopedSpendingPace,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';
import type {PostgresDriver} from 'typeorm/driver/postgres/PostgresDriver';

import {getApp} from '../../setup/e2e.setup';
import {HOLDER, TO_OWN_ACCOUNT, bankRow, createOwnerReportingIn, named} from '../../utils/bank-rows';
import {listenOnLoopback} from '../../utils/http-server';
import {md5} from '../../utils/md5';
import {deleteStoredRow} from '../../utils/named-rows';
import {aroundQuery} from '../../utils/query-utils';
import {
	AS_OF,
	BALANCE_TREND,
	BREAKDOWN,
	CASH_FLOW,
	LIST,
	NO_TOTALS,
	ONE_OFFS,
	PACE,
	PERIOD_SPENDING,
	RANKING,
	RECURRING,
	SCOPED_READS,
	STANDS_OUT,
	SUMMARY,
	TAG_SPENDING,
	cents,
	euros,
	reportReader,
	scopeTo,
	spent,
} from '../../utils/report-utils';

const MARKET = {description: 'Example Market'};
const STORED_PERIODS = 'unnest($3::date[], $4::date[]) period';

const syncedDays = (syncCoveredFrom: string, syncCoveredThrough: string) => ({syncCoveredFrom, syncCoveredThrough});

async function createReportAccounts(...accounts: TestBankAccountInput[]) {
	const {agent, bankData} = await createOwnerReportingIn('EUR', [{accounts}]);
	const [{bankAccounts}] = bankData;
	return {
		person: agent,
		ids: bankAccounts.map(({id}) => id),
		transactionIds: bankAccounts.map(({transactionIds}) => transactionIds),
	};
}

const get = <T>(path: string, query: object, person: TestAgent) => reportReader(person).get<T>(path, query);
const summaryOf = (person: TestAgent, month: string, asOf = AS_OF) =>
	get<ScopedBankTransactionSummary>(SUMMARY, {month, asOf, ...scopeTo()}, person);
const paceOf = (person: TestAgent, asOf = AS_OF) => get<ScopedSpendingPace>(PACE, {asOf, ...scopeTo()}, person);
const breakdownOf = (person: TestAgent, from: string, to: string, by = 'category', asOf = AS_OF) =>
	get<ScopedBankTransactionBreakdown>(BREAKDOWN, {interval: 'month', by, from, to, asOf, ...scopeTo()}, person);
const listOf = async (person: TestAgent, from: string, to: string, asOf = AS_OF) => {
	const query = {asOf, ...scopeTo(), filter: {date: {from, to}}, pagination: {pageSize: 50}};
	return (await get<ScopedBankTransactionsResponse>(LIST, query, person)).transactions;
};
const totalOf = ({periods}: ScopedBankTransactionBreakdown) =>
	euros(periods.reduce((total, period) => total + cents(period.total ?? '0'), 0));

describe('Report scope over partly covered months', () => {
	afterEach(() => jest.restoreAllMocks());

	it('compares a period without a counted day with nothing, though the one before is complete', async () => {
		const {person} = await createReportAccounts({
			...syncedDays('2026-09-01', '2026-10-31'),
			transactions: [bankRow('2026-10-05', '-10.00')],
		});
		const november = {asOf: '2026-11-10', ...scopeTo(), 'scope[interval]': 'month', 'scope[period]': '2026-11-01'};

		const pace = await get<ScopedSpendingPace>(PACE, november, person);
		const summary = await get<ScopedBankTransactionSummary>(SUMMARY, november, person);
		expect(pace).toMatchObject({spending: null, comparisons: {previous: null, lastYear: null}});
		expect(summary).toMatchObject({through: null, comparisons: {previous: null, lastYear: null}});
	});

	it('counts what is stored on days without coverage inside the range, and calls an account new while a compared month is older', async () => {
		const {
			person,
			ids: [, started],
		} = await createReportAccounts(
			{
				...syncedDays('2026-05-01', '2026-06-20'),
				transactions: [
					bankRow('2026-06-05', '-10.00'),
					bankRow('2026-06-25', '-4.00'),
					bankRow('2026-07-03', '-2.00'),
				],
			},
			{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-08-01', '-6.00')]},
		);

		const wide = await breakdownOf(person, '2026-04-01', '2026-08-31');
		expect(wide.periods).toMatchObject([
			{start: '2026-04-01', end: '2026-04-30', complete: false, total: null, parts: []},
			{start: '2026-05-01', end: '2026-05-31', complete: true, total: '0.00', parts: []},
			{start: '2026-06-01', end: '2026-06-30', complete: true, total: '14.00'},
			{start: '2026-07-01', end: '2026-07-31', complete: true, total: '2.00'},
			{start: '2026-08-01', end: '2026-08-31', complete: true, total: '6.00'},
		]);
		expect(totalOf(wide)).toBe('22.00');
		expect(spent(await listOf(person, '2026-04-01', '2026-08-31'))).toBe('22.00');

		for (const [month, lastDay, spending] of [
			['2026-04', '30', null],
			['2026-06', '30', '14.00'],
			['2026-07', '31', '2.00'],
		] as const) {
			const range = [`${month}-01`, `${month}-${lastDay}`] as const;
			const summary = await summaryOf(person, month);
			const alone = await breakdownOf(person, ...range);

			expect(summary.totals.spending).toBe(spending);
			expect(alone.periods).toEqual(wide.periods.filter(({start}) => start === range[0]));
			expect(alone.periods[0].total).toBe(spending);
			expect(spent(await listOf(person, ...range))).toBe(spending ?? '0.00');
			expect(alone.scope).toEqual(summary.scope);
			expect(summary.scope).toMatchObject({through: range[1], missingDays: []});
		}
		expect(await summaryOf(person, '2026-04')).toMatchObject({
			through: null,
			totals: NO_TOTALS,
			daily: [],
			baseline: {months: [], daily: [], spendingByThrough: null},
			categories: [],
		});

		const asOf = '2026-06-30';
		const pace = await paceOf(person, asOf);
		const running = await breakdownOf(person, '2026-06-01', asOf, 'category', asOf);
		expect(pace).toMatchObject({spending: '10.00', scope: {through: '2026-06-20'}});
		expect((await summaryOf(person, '2026-06', asOf)).totals.spending).toBe('10.00');
		expect(running.periods).toMatchObject([{end: '2026-06-20', complete: false, total: '10.00'}]);
		expect(spent(await listOf(person, '2026-06-01', asOf, asOf))).toBe('10.00');

		const halfAugust = await breakdownOf(person, '2026-08-01', '2026-08-15');
		expect(halfAugust.periods).toMatchObject([{end: '2026-08-15', complete: false, total: '6.00'}]);

		const newAccounts = [{bankAccountId: started, coveredFrom: '2026-08-01'}];
		const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
		expect(await summaryOf(person, '2026-10')).toMatchObject({
			baseline: {months, spendingByThrough: '3.60'},
			scope: {newAccounts},
		});
		expect(await paceOf(person)).toMatchObject({usual: {months, month: '4.40'}, scope: {newAccounts}});
	});

	it('gives June one figure in every read, on its last day and inside June to August later', async () => {
		const {person} = await createReportAccounts(
			{
				...syncedDays('2026-01-01', AS_OF),
				transactions: [bankRow('2026-06-05', '-10.00'), bankRow('2026-07-03', '-2.00')],
			},
			{transactionsFetchedThrough: '2026-05-10', transactions: [bankRow('2026-06-25', '-4.00')]},
		);
		const june = ['2026-06-01', '2026-06-30'] as const;

		const pace = await paceOf(person, june[1]);
		expect(pace).toMatchObject({spending: '14.00', scope: {through: june[1]}});
		for (const asOf of [june[1], AS_OF]) {
			expect((await summaryOf(person, '2026-06', asOf)).totals.spending).toBe('14.00');
			expect((await breakdownOf(person, ...june, 'category', asOf)).periods[0].total).toBe('14.00');
			expect(spent(await listOf(person, ...june, asOf))).toBe('14.00');
		}
		const wide = await breakdownOf(person, june[0], '2026-08-31');
		expect(wide.periods.map(({total}) => total)).toEqual(['14.00', '2.00', '0.00']);
		const listed = await listOf(person, june[0], '2026-08-31');
		expect(spent(listed.filter(({date}) => date?.startsWith('2026-06')))).toBe('14.00');
	});

	it('knows a month without a covered day from any transaction the list gives for it', async () => {
		const {person} = await createReportAccounts(
			{
				name: HOLDER,
				transactionsFetchedThrough: '2026-02-20',
				transactions: [
					bankRow('2026-02-01', '-10.00'),
					bankRow('2026-03-10', '40.00', {category: 'INCOME'}),
					bankRow('2026-04-10', '-7.00', {currency: 'CHF'}),
					bankRow('2026-05-10', '-50.00', TO_OWN_ACCOUNT),
					bankRow('2026-06-10', '-3.00', {leftOutOfTotals: true}),
					bankRow('2026-07-10', '9.00', {category: null, description: 'Exchanged to EUR'}),
					bankRow('2026-09-10', '-25.00'),
				],
			},
			{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-10-01', '-6.00')]},
			{
				currency: 'GBP',
				hidden: true,
				transactions: [bankRow('2026-07-10', '-7.50', {category: null, description: 'Exchanged to EUR'})],
			},
		);
		const monthly = {
			'2026-02': {spending: '10.00', income: '0.00', net: '-10.00', ownTransfers: '0.00'},
			'2026-03': {spending: '0.00', income: '40.00', net: '40.00', ownTransfers: '0.00'},
			'2026-04': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-05': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '50.00'},
			'2026-06': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-07': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-08': NO_TOTALS,
			'2026-09': {spending: '25.00', income: '0.00', net: '-25.00', ownTransfers: '0.00'},
			'2026-10': {spending: '6.00', income: '0.00', net: '-6.00', ownTransfers: '0.00'},
		};

		const breakdown = await breakdownOf(person, '2026-02-01', AS_OF);
		const incomeBreakdown = await breakdownOf(person, '2026-02-01', AS_OF, 'source');
		const everyRow = await breakdownOf(person, '2026-02-01', AS_OF, 'allCategories');
		const listed = await listOf(person, '2026-02-01', AS_OF);
		const cashFlow = await get<ScopedBankTransactionCashFlow>(
			CASH_FLOW,
			{interval: 'month', from: '2026-02-01', to: AS_OF, asOf: AS_OF, ...scopeTo()},
			person,
		);

		expect(cashFlow.periods.map(({spending, income, net}) => ({spending, income, net}))).toEqual(
			Object.values(monthly).map(({spending, income, net}) => ({spending, income, net})),
		);
		for (const [month, totals] of Object.entries(monthly)) {
			expect((await summaryOf(person, month)).totals).toEqual(totals);
		}
		expect(breakdown.periods.map(({total}) => total)).toEqual(Object.values(monthly).map(({spending}) => spending));
		expect(incomeBreakdown.periods.map(({total}) => total)).toEqual(
			Object.values(monthly).map(({income}) => income),
		);
		expect(everyRow.periods.map(({total}) => total)).toEqual([
			'-10.00',
			'40.00',
			'0.00',
			'-50.00',
			'-3.00',
			'0.00',
			null,
			'-25.00',
			'-6.00',
		]);
		expect(breakdown.periods.map(({complete}) => complete)).toEqual([
			...Array<boolean>(6).fill(true),
			false,
			true,
			false,
		]);
		expect(breakdown.periods.map(({excluded}) => excluded.missingBaseAmount)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0]);
		expect(new Set(listed.map(({date}) => date?.slice(0, 7)))).toEqual(
			new Set(Object.keys(monthly).filter((month) => month !== '2026-08')),
		);

		const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-09'];
		expect(await summaryOf(person, '2026-10')).toMatchObject({baseline: {months, spendingByThrough: '4.17'}});
		expect(await paceOf(person)).toMatchObject({usual: {months, month: '4.17'}});
		expect(
			await get<ScopedPeriodSpending>(
				PERIOD_SPENDING,
				{interval: 'month', period: '2026-10-01', asOf: AS_OF, ...scopeTo()},
				person,
			),
		).toMatchObject({
			comparisons: {usual: {periods: months.map((month) => `${month}-01`)}},
			total: {spending: '6.00'},
		});
	});

	it.each([
		['with a scope', () => scopeTo()],
		['without a scope', () => ({})],
	])(
		'totals only the rows of the month asked for while too few earlier months are known, %s',
		async (_name, scope) => {
			const {person} = await createReportAccounts(
				{...syncedDays('2026-01-01', '2026-01-31'), transactions: [bankRow('2026-01-05', '-10.00')]},
				{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-10-01', '-6.00')]},
			);
			const log = jest.spyOn(getApp().get(DataSource).logger, 'logQuery');

			const summary = await get<object>(SUMMARY, {month: '2026-10', asOf: AS_OF, ...scope()}, person);
			const pace = await get<object>(PACE, {asOf: AS_OF, ...scope()}, person);

			expect(summary).toMatchObject({totals: {spending: '6.00'}, baseline: {months: []}});
			expect(pace).toMatchObject({spending: '6.00', usual: null});
			const firstDays = log.mock.calls
				.filter(([sql]) => sql.includes('AS "flow"'))
				.map(
					([, parameters]) =>
						(parameters as unknown[]).filter((value) => /^\d{4}-\d\d-\d\d$/.test(String(value))).sort()[0],
				);
			expect(firstDays).toEqual(['2026-10-01', '2026-10-01']);
		},
	);

	describe.each([
		[SUMMARY, {month: '2026-10', asOf: AS_OF}, {baseline: {spendingByThrough: '8.00'}}],
		[PACE, {asOf: AS_OF}, {usual: {month: '8.00'}, firstDate: '2026-08-01'}],
	])('answers %s from one reading', (path, query, expected) => {
		it('when a month’s only transaction is deleted during the request', async () => {
			const {
				person,
				transactionIds: [[only]],
			} = await createReportAccounts(
				{...syncedDays('2026-06-20', '2026-06-25'), transactions: [bankRow('2026-08-01', '-10.00')]},
				{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-09-01', '-6.00')]},
			);
			const before = jest.fn(() => deleteStoredRow(only));
			aroundQuery(STORED_PERIODS, {before});

			expect(await get<object>(path, {...query, ...scopeTo()}, person)).toMatchObject(expected);
			expect(before).toHaveBeenCalledTimes(1);
		});

		it('when a bank is removed during the request', async () => {
			await listenOnLoopback();
			const {agent: person, bankData} = await createOwnerReportingIn('EUR', [
				{accounts: [{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-08-01', '-10.00')]}]},
				{accounts: [{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-09-01', '-6.00')]}]},
			]);
			const after = jest.fn(async () => {
				await person
					.delete(`/bank-connections/${bankData[0].connectionId}`)
					.send({confirmation: 'DELETE'})
					.expect(204);
			});
			aroundQuery('"fetchedThrough"', {after});

			expect(await get<object>(path, {...query, ...scopeTo()}, person)).toMatchObject(expected);
			expect(after).toHaveBeenCalledTimes(1);
		});
	});

	describe('when a bank is removed during the request', () => {
		const PERIOD = {interval: 'month', period: '2026-10-01', asOf: AS_OF};
		const CHART = {interval: 'month', from: '2026-08-01', to: AS_OF, asOf: AS_OF};
		const tagged: Partial<TestBankTransactionInput> = {...MARKET, tags: [{name: 'Trip', color: 'blue'}]};
		const oneMonthEach: TestBankAccountInput[] = [
			{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-08-01', '-10.00', tagged)]},
			{
				transactionsFetchedThrough: AS_OF,
				transactions: [bankRow('2026-09-01', '-6.00', tagged), bankRow('2026-10-02', '-1.00', tagged)],
			},
		];
		const threeDearMonths: TestBankAccountInput[] = [
			{
				transactionsFetchedThrough: AS_OF,
				transactions: ['06', '07', '08'].map((month) =>
					bankRow(`2026-${month}-01`, '-100.00', {description: `Example Shop ${month}`}),
				),
			},
			{
				transactionsFetchedThrough: AS_OF,
				transactions: [
					bankRow('2026-09-01', '-10.00', {description: 'Example Bakery'}),
					bankRow('2026-10-05', '-20.00', {description: 'Example Books'}),
				],
			},
		];
		const oneBankBehind: TestBankAccountInput[] = [
			{
				balance: '100.00',
				transactionsFetchedThrough: '2026-10-10',
				transactions: [bankRow('2026-10-03', '-50.00')],
			},
			{
				balance: '30.00',
				transactionsFetchedThrough: AS_OF,
				transactions: [bankRow('2026-10-05', '-6.00'), bankRow('2026-10-15', '-7.00')],
			},
		];
		const dearerSince = (day: string, name: string, before: string, now: string) =>
			['04', '05', '06', '07', '08', '09', '10'].map((month) =>
				bankRow(`2026-${month}-${day}`, month === '10' ? now : before, {
					...named(name),
					category: 'ENTERTAINMENT',
				}),
			);
		const aBillEach: TestBankAccountInput[] = [
			{
				transactionsFetchedThrough: '2026-10-10',
				transactions: dearerSince('01', 'Example Video', '-10.00', '-12.00'),
			},
			{transactionsFetchedThrough: AS_OF, transactions: dearerSince('15', 'Example Music', '-20.00', '-24.00')},
		];

		const removeDuring = async (path: string, query: object, accounts: TestBankAccountInput[], sqlPart: string) => {
			await listenOnLoopback();
			const {agent: person, bankData} = await createOwnerReportingIn(
				'EUR',
				accounts.map((account) => ({accounts: [account]})),
			);
			const read = () => get<object>(path, {...query, ...scopeTo()}, person);
			const before = await read();
			const remove = jest.fn(async () => {
				await person
					.delete(`/bank-connections/${bankData[0].connectionId}`)
					.send({confirmation: 'DELETE'})
					.expect(204);
			});
			aroundQuery(sqlPart, {after: remove});
			const during = await read();
			expect(remove).toHaveBeenCalledTimes(1);
			const after = await read();
			expect(after).not.toEqual(before);
			return {before, during, after};
		};

		type ReportOverBanks = [path: string, query: object, accounts: TestBankAccountInput[]];
		const knowingRecurringPayments: ReportOverBanks[] = [
			[STANDS_OUT, {asOf: AS_OF}, threeDearMonths],
			[ONE_OFFS, PERIOD, oneBankBehind],
			[RECURRING, {asOf: AS_OF}, aBillEach],
			[`${RECURRING}/changes`, {month: '2026-10', asOf: AS_OF}, aBillEach],
		];

		it.each<ReportOverBanks>([
			[PERIOD_SPENDING, PERIOD, oneMonthEach],
			[RANKING, PERIOD, oneMonthEach],
			[TAG_SPENDING, PERIOD, oneMonthEach],
			[CASH_FLOW, CHART, oneMonthEach],
			[BREAKDOWN, {...CHART, by: 'category'}, oneMonthEach],
			[BALANCE_TREND, CHART, oneBankBehind],
			['/bank-connections/coverage', {asOf: AS_OF}, oneBankBehind],
			...knowingRecurringPayments,
			[`${RECURRING}/summary`, {asOf: AS_OF}, aBillEach],
			[`${RECURRING}/expected`, {asOf: AS_OF, from: AS_OF, to: '2026-11-30'}, aBillEach],
		])('answers %s as before the removal when it read the covered days first', async (path, query, accounts) => {
			const {before, during} = await removeDuring(path, query, accounts, '"fetchedThrough"');
			expect(during).toEqual(before);
		});

		it.each(knowingRecurringPayments)(
			'answers %s as after the removal when it only knew the recurring payments',
			async (path, query, accounts) => {
				const {during, after} = await removeDuring(path, query, accounts, '"storedInputVersion"');
				expect(during).toEqual(after);
			},
		);
	});

	it.each(SCOPED_READS)(
		'answers the %s with a single database connection free',
		async (_report, url) => {
			const {person} = await createReportAccounts({
				transactionsFetchedThrough: AS_OF,
				transactions: [
					bankRow('2026-09-01', '-6.00', MARKET),
					bankRow('2026-10-02', '-90.00', {...MARKET, tags: [{name: 'Trip', color: 'blue'}]}),
				],
			});
			const dataSource = getApp().get(DataSource);
			const {max} = (dataSource.driver as PostgresDriver).master.options;
			const held = Array.from({length: max - 1}, () => dataSource.createQueryRunner());
			try {
				for (const runner of held) await runner.connect();
				await person.get(url).query(scopeTo()).timeout(10_000).expect(200);
			} finally {
				for (const runner of held) await runner.release();
			}
		},
		20_000,
	);

	it('gives a bill’s last payment as a one-off purchase when too few payments are left once the bill was recognized', async () => {
		const {
			person,
			transactionIds: [[first]],
		} = await createReportAccounts({
			transactionsFetchedThrough: AS_OF,
			transactions: ['08', '09', '10'].map((month) =>
				bankRow(`2026-${month}-01`, '-90.00', {...named('Example Video'), category: 'ENTERTAINMENT'}),
			),
		});
		const purchases = async () => {
			const query = {interval: 'month', period: '2026-10-01', asOf: AS_OF, ...scopeTo()};
			return (await get<ScopedOneOffPurchases>(ONE_OFFS, query, person)).purchases;
		};
		expect(await purchases()).toEqual([]);
		const remove = jest.fn(() => deleteStoredRow(first));
		aroundQuery('"storedInputVersion"', {after: remove});

		expect(await purchases()).toEqual([
			expect.objectContaining({amountInBaseCurrency: '-90.00', recurring: false}),
		]);
		expect(remove).toHaveBeenCalledTimes(1);
	});

	it('totals a merchant’s history from one reading when its only payment in a period is deleted during the request', async () => {
		const {
			person,
			transactionIds: [[only]],
		} = await createReportAccounts(
			{...syncedDays('2026-06-20', '2026-06-25'), transactions: [bankRow('2026-07-05', '-10.00', MARKET)]},
			{transactionsFetchedThrough: AS_OF, transactions: [bankRow('2026-09-01', '-6.00', MARKET)]},
		);
		const before = jest.fn(() => deleteStoredRow(only));
		aroundQuery(STORED_PERIODS, {before});

		const history = await get<ScopedMerchantGroupPeriods>(
			`/merchants/k_${md5('example market')}/periods`,
			{interval: 'month', from: '2026-07-01', to: '2026-07-31', asOf: AS_OF, ...scopeTo()},
			person,
		);
		expect(history.periods).toEqual([
			{start: '2026-07-01', end: '2026-07-31', complete: true, spent: '10.00', received: '0.00', count: 1},
		]);
		expect(before).toHaveBeenCalledTimes(1);
	});

	it.each([
		['its existence', 'AS "found"'],
		['the accounts’ coverage', '"fetchedThrough"'],
	])(
		'totals a merchant’s history from one reading when its only payment is deleted right after %s is read',
		async (_read, sqlPart) => {
			const {
				person,
				transactionIds: [[payment]],
			} = await createReportAccounts({
				...syncedDays('2026-09-01', AS_OF),
				transactions: [bankRow('2026-10-03', '-10.00', MARKET)],
			});
			const after = jest.fn(() => deleteStoredRow(payment));
			aroundQuery(sqlPart, {after});

			const history = await get<ScopedMerchantGroupPeriods>(
				`/merchants/k_${md5('example market')}/periods`,
				{interval: 'month', from: '2026-10-01', to: '2026-10-05', asOf: AS_OF, ...scopeTo()},
				person,
			);
			expect(history.periods).toMatchObject([{start: '2026-10-01', end: '2026-10-05', spent: '10.00', count: 1}]);
			expect(after).toHaveBeenCalledTimes(1);
		},
	);

	it('answers every requested period for an account with coverage and no transactions', async () => {
		const {
			person,
			ids: [account],
		} = await createReportAccounts(syncedDays('2026-09-01', '2026-09-30'));

		expect(await breakdownOf(person, '2026-08-01', AS_OF)).toMatchObject({
			periods: [
				{start: '2026-08-01', complete: false, total: null},
				{start: '2026-09-01', complete: true, total: '0.00'},
				{start: '2026-10-01', complete: false, total: null},
			],
			scope: {heldBackBy: [{bankAccountId: account, coveredThrough: '2026-09-30'}]},
		});
	});
});
