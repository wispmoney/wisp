import type {
	BankTransaction,
	BankTransactionTotals,
	ScopedBankBalanceTrend,
	ScopedBankTransactionBreakdown,
	ScopedBankTransactionCashFlow,
	ScopedBankTransactionSummary,
	ScopedBankTransactionsResponse,
	ScopedMerchantGroupsResponse,
	ScopedMerchantRanking,
	ScopedOneOffPurchases,
	ScopedPeriodSpending,
	ScopedSpendingPace,
	ScopedStandsOut,
	ScopedTagSpending,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {type CamtEntry, EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {
	AS_OF,
	BALANCE_TREND,
	BREAKDOWN,
	CASH_FLOW,
	LIST,
	MERCHANTS,
	NO_TOTALS,
	ONE_OFFS,
	PACE,
	PERIOD_SPENDING,
	RANKING,
	RECURRING,
	STANDS_OUT,
	SUMMARY,
	TAG_SPENDING,
	TOTALS,
	cents,
	euros,
	received,
	reportReader,
	scopeTo,
	spent,
} from '../../utils/report-utils';

enableFileImportE2e();

const OCTOBER = {from: '2026-10-01', to: '2026-10-31'};
const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

type AccountName = 'current' | 'late' | 'stale' | 'new' | 'gapped' | 'hidden';

const at = (description: string) => ({description});
const TRIP = {tags: [{name: 'Trip', color: 'blue'}]} satisfies Partial<TestBankTransactionInput>;
const HOME = {tags: [{name: 'Home', color: 'green'}]} satisfies Partial<TestBankTransactionInput>;

async function createHousehold(): Promise<{agent: TestAgent; ids: Record<AccountName, string>}> {
	const {agent, bankData} = await createOwner({
		bankData: [
			{
				syncedAt: `${AS_OF}T12:00:00.000Z`,
				accounts: [
					{
						transactionsFetchedThrough: AS_OF,
						balance: '1000.00',
						transactions: [
							...USUAL_MONTHS.flatMap((month) => [
								bankRow(`${month}-05`, '-100.00', {...at('Example Rent'), ...HOME}),
								bankRow(`${month}-20`, '-50.00', {
									...at('Example Market'),
									...(month === '2026-09' && TRIP),
								}),
							]),
							bankRow('2026-10-02', '-30.00', {...at('Example Market'), ...TRIP}),
							bankRow('2026-10-15', '-20.00', at('Example Cafe')),
							bankRow('2026-01-01', '-1.00'),
							bankRow('2026-10-01', '2000.00', {...at('Example Employer'), category: 'INCOME'}),
							bankRow('2026-10-03', '-7.00', {currency: 'CHF'}),
							bankRow('2026-10-04', '300.00', {currency: 'CHF', category: 'INCOME'}),
						],
					},
					{
						name: 'Stale',
						transactionsFetchedThrough: '2026-08-20',
						transactions: [
							bankRow('2026-01-03', '-10.00'),
							bankRow('2026-05-10', '-60.00', at('Example Market')),
							bankRow('2026-10-05', '-5.00'),
						],
					},
					{
						name: 'New',
						transactionsFetchedThrough: AS_OF,
						transactions: [bankRow('2026-10-06', '-40.00', {...at('Example Shop'), ...TRIP})],
					},
					{
						name: 'Gapped',
						iban: EXAMPLE_IBAN,
						transactionsFetchedThrough: AS_OF,
						transactions: [
							bankRow('2026-01-04', '-10.00'),
							bankRow('2026-10-02', '-9.00', at('Example Kiosk')),
							bankRow('2026-10-12', '-11.00', at('Example Kiosk')),
						],
					},
					{
						name: 'Hidden',
						hidden: true,
						transactionsFetchedThrough: AS_OF,
						transactions: [bankRow('2026-10-08', '-999.00')],
					},
				],
			},
			{
				syncedAt: '2026-10-14T12:00:00.000Z',
				accounts: [
					{
						name: 'Late',
						transactionsFetchedThrough: '2026-10-14',
						balance: '500.00',
						transactions: [
							bankRow('2026-01-02', '-10.00'),
							bankRow('2026-10-10', '-12.00', {...at('Example Market'), category: 'GROCERIES'}),
						],
					},
				],
			},
		],
	});
	const [[current, stale, added, gapped, hidden], [late]] = bankData.map(({bankAccounts}) =>
		bankAccounts.map(({id}) => id),
	);
	const kiosk = (bookingDate: string, amount: string): CamtEntry => ({amount, bookingDate, info: 'Example Kiosk'});
	const statements = camt053([
		{
			entries: [kiosk('2026-10-02', '9.00')],
			opening: '109.00',
			openingDate: '2026-10-01',
			closing: '100.00',
			closingDate: '2026-10-04',
		},
		{
			entries: [kiosk('2026-10-12', '11.00')],
			opening: '95.00',
			openingDate: '2026-10-08',
			closing: '84.00',
			closingDate: '2026-10-12',
		},
	]);
	expect((await importFile(agent, Buffer.from(statements))).body).toMatchObject({
		rowsAdded: 0,
		rowsAlreadyPresent: 2,
		statementGaps: [{bankAccountId: gapped, from: '2026-10-04', to: '2026-10-08'}],
	});
	return {agent, ids: {current, late, stale, new: added, gapped, hidden}};
}

describe('Report scope', () => {
	let agent: TestAgent;
	let ids: Record<AccountName, string>;

	beforeEach(async () => {
		({agent, ids} = await createHousehold());
	});

	const scopeOf = (...names: AccountName[]) => scopeTo(...names.map((name) => ids[name]));
	const get = <T>(path: string, query: object) => reportReader(agent).get<T>(path, query);
	const getSummary = (names: AccountName[], month = '2026-10', asOf = AS_OF) =>
		get<ScopedBankTransactionSummary>(SUMMARY, {month, asOf, ...scopeOf(...names)});
	const getPace = (names: AccountName[], asOf = AS_OF) => get<ScopedSpendingPace>(PACE, {asOf, ...scopeOf(...names)});
	const getBreakdown = (
		names: AccountName[],
		range = {from: '2026-08-01', to: AS_OF},
		by = 'category',
		asOf = range.to,
	) => get<ScopedBankTransactionBreakdown>(BREAKDOWN, {interval: 'month', by, ...range, asOf, ...scopeOf(...names)});

	const getCashFlow = (names: AccountName[], range = {from: '2026-08-01', to: AS_OF}, asOf = range.to) =>
		get<ScopedBankTransactionCashFlow>(CASH_FLOW, {interval: 'month', ...range, asOf, ...scopeOf(...names)});

	const getPeriodSpending = (names: AccountName[], period = '2026-10-01', asOf = AS_OF) =>
		get<ScopedPeriodSpending>(PERIOD_SPENDING, {interval: 'month', period, asOf, ...scopeOf(...names)});

	async function listAll(names: AccountName[], date?: {from?: string; to?: string}, asOf = AS_OF) {
		const rows: BankTransaction[] = [];
		for (let pageIndex = 0; ; pageIndex++) {
			const page = await get<ScopedBankTransactionsResponse>(LIST, {
				asOf,
				...scopeOf(...names),
				pagination: {pageIndex, pageSize: 5},
				...(date && {filter: {date}}),
			});
			rows.push(...page.transactions);
			if (rows.length >= page.total) return {rows, pages: pageIndex + 1, scope: page.scope};
		}
	}

	type Expected = {spending: string; income: string; through: string; pages: number};
	async function reconcile(names: AccountName[], {spending, income, through, pages}: Expected) {
		const summary = await getSummary(names);
		const pace = await getPace(names);
		const breakdown = await getBreakdown(names);
		const incomeBreakdown = await getBreakdown(names, undefined, 'source');
		const list = await listAll(names, OCTOBER);
		const cashFlow = await getCashFlow(names);
		const periodSpending = await getPeriodSpending(names);

		expect(list.pages).toBe(pages);
		expect({spending: spent(list.rows), income: received(list.rows)}).toEqual({spending, income});
		expect(summary).toMatchObject({through, totals: {spending, income}});
		expect(pace).toMatchObject({lastCoveredDay: through, spending, income});
		expect(breakdown.periods.at(-1)).toMatchObject({start: '2026-10-01', end: through, total: spending});
		expect(incomeBreakdown.periods.at(-1)).toMatchObject({end: through, total: income});
		expect(cashFlow.periods.at(-1)).toMatchObject({
			start: '2026-10-01',
			end: through,
			spending,
			income,
			net: euros(cents(income) - cents(spending)),
		});
		expect(cashFlow.scope).toEqual(breakdown.scope);
		expect(periodSpending).toMatchObject({
			through,
			lastCoveredDay: through,
			total: {spending, usual: summary.baseline.spendingByThrough},
			excluded: breakdown.periods.at(-1)!.excluded,
			scope: summary.scope,
		});
		expect(summary.scope).toMatchObject({from: '2026-10-01', through});
		expect(pace.scope).toEqual(summary.scope);
		expect(list.scope).toMatchObject({...summary.scope, newAccounts: list.scope.newAccounts});
		expect(breakdown.scope).toMatchObject({from: '2026-08-01', through, heldBackBy: summary.scope.heldBackBy});

		const {bankAccountIds, from, through: to} = summary.scope;
		expect(
			await get<BankTransactionTotals>(TOTALS, {
				'filter[bankAccountIds][]': bankAccountIds,
				filter: {date: {from, to}},
			}),
		).toMatchObject({spending, income, excluded: summary.excluded});

		const september = await listAll(names, {from: '2026-09-01', to: '2026-09-30'});
		expect(breakdown.periods.find(({start}) => start === '2026-09-01')?.total).toBe(spent(september.rows));
		expect(cashFlow.periods.find(({start}) => start === '2026-09-01')?.spending).toBe(spent(september.rows));
		return {summary, pace, breakdown, incomeBreakdown, cashFlow, periodSpending};
	}

	it('stops at the late bank’s day, names the accounts behind it and keeps the usual line beside a new account', async () => {
		const {summary, pace} = await reconcile(['current', 'late', 'stale', 'new'], {
			spending: '87.00',
			income: '2000.00',
			through: '2026-10-14',
			pages: 2,
		});

		expect(summary.scope).toEqual({
			bankAccountIds: expect.arrayContaining([ids.current, ids.late, ids.stale, ids.new]),
			from: '2026-10-01',
			through: '2026-10-14',
			heldBackBy: [{bankAccountId: ids.late, coveredThrough: '2026-10-14'}],
			outOfDate: [{bankAccountId: ids.stale, coveredThrough: '2026-08-20'}],
			newAccounts: [{bankAccountId: ids.new, coveredFrom: '2026-10-06'}],
			laterAccounts: [],
			missingDays: [],
		});
		expect(summary.baseline).toMatchObject({months: USUAL_MONTHS, spendingByThrough: '110.00'});
		expect(summary.categories).toEqual([
			{category: 'SHOPPING', spending: '75.00', count: 3, baselineAverage: '110.00'},
			{category: 'GROCERIES', spending: '12.00', count: 1, baselineAverage: '0.00'},
		]);
		expect(pace.daily).toHaveLength(14);
		expect(pace.uncovered).toEqual([{from: 15, to: 17}]);
		expect(pace.usual).toMatchObject({months: USUAL_MONTHS, byLastCoveredDay: '110.00', month: '160.00'});
	});

	const RANKED: AccountName[] = ['current', 'late', 'stale', 'new'];
	const october = (...chosen: AccountName[]) => ({
		interval: 'month',
		period: '2026-10-01',
		asOf: AS_OF,
		...scopeOf(...chosen),
	});
	const COMPARED = {usual: '0.00', previous: '0.00', lastYear: null};
	const PAID_BEFORE = {spending: '0.00', usual: '100.00', previous: '100.00', lastYear: null};

	it('ranks the chosen accounts’ merchants through the late bank’s day, with the ones paid only before', async () => {
		const summary = await getSummary(RANKED);
		const ranking = await get<ScopedMerchantRanking>(RANKING, october(...RANKED));

		expect(ranking).toMatchObject({through: '2026-10-14', spending: '82.00', total: 2, scope: summary.scope});
		expect(ranking.merchants).toEqual([
			expect.objectContaining({
				name: 'Example Market',
				count: 2,
				spending: '42.00',
				...COMPARED,
				usual: '10.00',
				isNew: false,
			}),
			expect.objectContaining({name: 'Example Shop', count: 1, spending: '40.00', ...COMPARED, isNew: true}),
		]);
		expect(ranking.unspentMerchants).toEqual([
			expect.objectContaining({name: 'Example Rent', kind: 'MERCHANT', ...PAID_BEFORE}),
		]);

		const late = await get<ScopedMerchantRanking>(RANKING, october('late'));
		expect(late).toMatchObject({spending: '12.00', unspentMerchants: []});
		expect(late.merchants).toEqual([expect.objectContaining({name: 'Example Market', isNew: true})]);
	});

	it('lists the chosen accounts’ merchants through the late bank’s day, in one category and by name', async () => {
		const merchants = (query: object, ...names: AccountName[]) =>
			get<ScopedMerchantGroupsResponse>(MERCHANTS, {asOf: AS_OF, ...scopeOf(...names), ...query});
		const month = {from: '2026-10-01', to: '2026-10-31'};
		const summary = await getSummary(RANKED);
		const list = await listAll(RANKED, month);

		const all = await merchants(month, ...RANKED);
		expect(all).toEqual({
			baseCurrency: 'EUR',
			total: 3,
			totalWithSpending: 2,
			merchants: [
				expect.objectContaining({name: 'Example Market', spent: '42.00', count: 2, lastDate: '2026-10-10'}),
				expect.objectContaining({name: 'Example Shop', spent: '40.00', count: 1}),
				expect.objectContaining({name: 'Example Employer', spent: '0.00', count: 1}),
			],
			scope: list.scope,
		});
		expect(all.scope.through).toBe(summary.scope.through);
		const late = [expect.objectContaining({name: 'Example Market', spent: '12.00', count: 1})];
		expect(await merchants({...month, category: 'GROCERIES'}, ...RANKED)).toMatchObject({
			total: 1,
			merchants: late,
		});
		expect((await merchants({...month, search: 'market'}, 'late')).merchants).toEqual(late);
		expect(await merchants({from: '2026-10-15'}, ...RANKED)).toMatchObject({
			total: 0,
			totalWithSpending: 0,
			merchants: [],
			scope: {from: '2026-10-15', through: null, heldBackBy: summary.scope.heldBackBy},
		});
	});

	it('adds up the chosen accounts’ tagged spending through the late bank’s day, with the tags used only before', async () => {
		const summary = await getSummary(RANKED);
		const tags = await get<ScopedTagSpending>(TAG_SPENDING, october(...RANKED));

		expect(tags).toMatchObject({through: '2026-10-14', tagged: '70.00', scope: summary.scope});
		expect(tags.tags).toEqual([
			expect.objectContaining({name: 'Trip', spending: '70.00', ...COMPARED, isNew: false}),
		]);
		expect(tags.unspentTags).toEqual([expect.objectContaining({name: 'Home', ...PAID_BEFORE})]);
		expect(await get<ScopedTagSpending>(TAG_SPENDING, october('late'))).toMatchObject({
			tagged: '0.00',
			tags: [],
			unspentTags: [],
		});
	});

	const PICKED: AccountName[] = ['current', 'late', 'new'];

	it('picks one-off purchases from the chosen accounts through the late bank’s day', async () => {
		const pace = await getPace(PICKED);
		const oneOffs = await get<ScopedOneOffPurchases>(ONE_OFFS, october(...PICKED));

		expect(oneOffs).toMatchObject({through: '2026-10-14', scope: pace.scope});
		expect(oneOffs.purchases.map(({amount, date}) => [date, euros(cents(amount))])).toEqual([
			['2026-10-06', '-40.00'],
			['2026-10-02', '-30.00'],
			['2026-10-10', '-12.00'],
		]);
		const late = await get<ScopedOneOffPurchases>(ONE_OFFS, october('late'));
		expect(late.purchases.map(({date}) => date)).toEqual(['2026-10-10']);
	});

	it('names what stands out in the chosen accounts through the late bank’s day', async () => {
		const pace = await getPace(PICKED);
		const standsOut = await get<ScopedStandsOut>(STANDS_OUT, {asOf: AS_OF, ...scopeOf(...PICKED)});

		expect(standsOut).toMatchObject({
			month: '2026-10',
			items: [
				{
					kind: 'CATEGORY_ABOVE',
					category: 'GROCERIES',
					spending: '12.00',
					usual: '0.00',
					through: '2026-10-14',
				},
				{kind: 'ONE_OFF', transaction: {date: '2026-10-06', displayDescription: 'Example Shop'}},
			],
			scope: pace.scope,
		});
	});

	it('gives the chosen accounts’ balances through the late bank’s day', async () => {
		const trend = await get<ScopedBankBalanceTrend>(BALANCE_TREND, {
			interval: 'month',
			from: '2026-10-01',
			to: AS_OF,
			asOf: AS_OF,
			...scopeOf('current', 'late'),
		});

		expect(trend.periods).toEqual([
			{
				start: '2026-10-01',
				end: '2026-10-14',
				complete: false,
				total: '1520.00',
				unknownBalances: 0,
				accounts: expect.arrayContaining([
					{id: ids.current, balance: '1020.00', ownBalance: '1020.00', unknown: false},
					{id: ids.late, balance: '500.00', ownBalance: '500.00', unknown: false},
				]),
			},
		]);
		expect(trend.periods[0].accounts).toHaveLength(2);
		expect(trend.scope).toEqual((await getCashFlow(['current', 'late'], {from: '2026-10-01', to: AS_OF})).scope);
	});

	it('counts every shown account on both sides of a statement gap, names its days and compares nothing', async () => {
		const {summary, pace, breakdown} = await reconcile([], {
			spending: '107.00',
			income: '2000.00',
			through: '2026-10-14',
			pages: 2,
		});
		const missingDays = [{bankAccountId: ids.gapped, from: '2026-10-05', to: '2026-10-07'}];

		expect(summary.scope.missingDays).toEqual(missingDays);
		expect(summary.scope.bankAccountIds).not.toContain(ids.hidden);
		expect(summary.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(summary.categories.map(({baselineAverage}) => baselineAverage)).toEqual([null, null]);
		expect(pace.usual).toBeNull();
		expect(pace.uncovered).toEqual([
			{from: 5, to: 7},
			{from: 15, to: 17},
		]);
		expect(breakdown.scope.missingDays).toEqual(missingDays);
	});

	it('takes usual from the one chosen account and says how many amounts have no exchange rate', async () => {
		const {summary, pace, breakdown, incomeBreakdown, cashFlow, periodSpending} = await reconcile(['current'], {
			spending: '50.00',
			income: '2000.00',
			through: '2026-10-18',
			pages: 1,
		});
		const everyRow = await getBreakdown(['current'], undefined, 'allCategories');
		const excluded = {missingBaseAmount: 1};

		expect(summary.baseline).toMatchObject({months: USUAL_MONTHS, spendingByThrough: '100.00'});
		expect(pace.usual).toMatchObject({month: '150.00'});
		expect(summary.excluded).toEqual({missingBaseAmount: 2});
		expect(pace.excluded).toEqual({missingBaseAmount: 2});
		expect(periodSpending.excluded).toEqual(excluded);
		expect(
			breakdown.periods.map(({start, complete, excluded: left}) => ({start, complete, excluded: left})),
		).toEqual([
			{start: '2026-08-01', complete: true, excluded: {missingBaseAmount: 0}},
			{start: '2026-09-01', complete: true, excluded: {missingBaseAmount: 0}},
			{start: '2026-10-01', complete: false, excluded},
		]);
		expect(everyRow.periods.at(-1)!.excluded).toEqual({missingBaseAmount: 2});
		expect(cashFlow.periods.map(({excluded: left}) => left.missingBaseAmount)).toEqual([0, 0, 2]);

		const endsToday = await getBreakdown(['current'], {from: '2026-09-01', to: '2026-09-30'});
		expect(endsToday.periods).toMatchObject([{end: '2026-09-30', complete: false, total: '150.00'}]);
		expect(incomeBreakdown.periods.at(-1)!.excluded).toEqual(excluded);
	});

	it.each<[string, AccountName[], Expected, string]>([
		['the late bank', ['late'], {spending: '12.00', income: '0.00', through: '2026-10-14', pages: 1}, '2026-01-02'],
		[
			'the new and the gapped account',
			['new', 'gapped'],
			{spending: '60.00', income: '0.00', through: '2026-10-18', pages: 1},
			'2026-01-04',
		],
	])('gives the same total and first day as its transactions for %s', async (_name, names, expected, firstDate) => {
		const {periodSpending} = await reconcile(names, expected);

		expect(periodSpending.firstDate).toBe(firstDate);
	});

	it('takes an account id in either case and counts it once', async () => {
		const query = {asOf: AS_OF, ...scopeOf('late'), 'scope[bankAccountIds][]': [ids.late.toUpperCase(), ids.late]};

		expect((await get<ScopedSpendingPace>(PACE, query)).scope.bankAccountIds).toEqual([ids.late]);
	});

	it('leaves a period after the last day the accounts all cover unknown and names the late account', async () => {
		const asOf = '2026-11-03';
		const names: AccountName[] = ['current', 'late'];
		const summary = await getSummary(names, '2026-11', asOf);
		const pace = await getPace(names, asOf);
		const breakdown = await getBreakdown(names, {from: '2026-10-01', to: asOf});
		const list = await listAll(names, {from: '2026-11-01'}, asOf);
		const heldBackBy = [{bankAccountId: ids.late, coveredThrough: '2026-10-14'}];

		expect(summary).toMatchObject({
			through: null,
			totals: NO_TOTALS,
			baseline: {months: [], spendingByThrough: null},
			categories: [],
			scope: {from: '2026-11-01', through: null, heldBackBy},
		});
		expect(pace).toMatchObject({spending: null, income: null, daily: [], scope: {through: null, heldBackBy}});
		expect(breakdown.periods).toEqual([
			expect.objectContaining({start: '2026-10-01', end: '2026-10-14', complete: false, total: '42.00'}),
			{start: '2026-11-01', end: asOf, complete: false, total: null, parts: [], excluded: {missingBaseAmount: 0}},
		]);
		expect(list).toMatchObject({rows: [], scope: {through: null, heldBackBy}});
		expect(await getPeriodSpending(names, '2026-11-01', asOf)).toMatchObject({
			through: null,
			total: {spending: null, usual: null, previous: null, lastYear: null},
			categories: [],
			scope: summary.scope,
		});
	});

	it('counts through the newest covered day when every chosen account is out of date', async () => {
		const august = await getSummary(['stale'], '2026-08');
		const october = await getSummary(['stale']);
		const outOfDate = [{bankAccountId: ids.stale, coveredThrough: '2026-08-20'}];

		expect(august).toMatchObject({through: '2026-08-20', totals: {spending: '0.00'}, scope: {outOfDate}});
		expect(october).toMatchObject({through: null, totals: NO_TOTALS, scope: {outOfDate, heldBackBy: outOfDate}});
	});

	it('lists the scope’s rows from the first one when the filter names no dates', async () => {
		const {rows, scope} = await listAll(['late', 'new']);

		expect(rows.map(({date}) => date)).toEqual(['2026-10-10', '2026-10-06', '2026-01-02']);
		expect(scope).toMatchObject({from: null, through: '2026-10-14', newAccounts: []});
	});

	it('answers without a scope as for every shown account, through the last day they all cover', async () => {
		const chart = {interval: 'month', from: '2026-08-01', to: AS_OF, asOf: AS_OF};
		const period = {interval: 'month', period: '2026-10-01', asOf: AS_OF};
		const ranking = await get<ScopedMerchantRanking>(RANKING, period);
		const reads: Array<[string, object]> = [
			[SUMMARY, {month: '2026-10', asOf: AS_OF}],
			[PACE, {asOf: AS_OF}],
			[BREAKDOWN, {...chart, by: 'category'}],
			[CASH_FLOW, chart],
			[BALANCE_TREND, chart],
			[PERIOD_SPENDING, period],
			[RANKING, period],
			[TAG_SPENDING, period],
			[ONE_OFFS, period],
			[`/merchants/${ranking.merchants[0].id}/periods`, chart],
			[STANDS_OUT, {asOf: AS_OF}],
			[RECURRING, {asOf: AS_OF}],
			[`${RECURRING}/summary`, {asOf: AS_OF}],
			[`${RECURRING}/expected`, {asOf: AS_OF, from: AS_OF, to: '2026-11-30'}],
		];
		for (const [path, query] of reads) {
			expect([path, await get<object>(path, query)]).toEqual([
				path,
				await get<object>(path, {...query, ...scopeOf()}),
			]);
		}

		const heldBackBy = [{bankAccountId: ids.late, coveredThrough: '2026-10-14'}];
		const summary = await get<ScopedBankTransactionSummary>(SUMMARY, {month: '2026-10', asOf: AS_OF});
		expect(summary).toMatchObject({
			through: '2026-10-14',
			totals: {spending: '107.00', income: '2000.00'},
			scope: {from: '2026-10-01', through: '2026-10-14', heldBackBy},
		});
		expect(summary.scope.bankAccountIds).not.toContain(ids.hidden);
		expect(ranking.scope).toMatchObject({through: '2026-10-14', heldBackBy});

		const asOf = '2026-11-03';
		const november = await get<ScopedBankTransactionSummary>(SUMMARY, {month: '2026-11', asOf});
		const cashFlow = await get<ScopedBankTransactionCashFlow>(CASH_FLOW, {
			...chart,
			from: '2026-10-01',
			to: asOf,
			asOf,
		});
		expect(november).toMatchObject({through: null, totals: NO_TOTALS, scope: {through: null, heldBackBy}});
		expect(cashFlow.periods).toMatchObject([
			{start: '2026-10-01', end: '2026-10-14', complete: false, spending: '107.00'},
			{start: '2026-11-01', end: asOf, complete: false, spending: null, income: null, net: null},
		]);
	});
});
