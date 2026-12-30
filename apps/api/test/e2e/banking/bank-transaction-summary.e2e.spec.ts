import type {BankTransactionDayTotals, BankTransactionReviewCounts, BankTransactionsResponse} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {bankRow, createOwnerWithoutMainCurrency} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {createOwner} from '../../utils/owner';
import {LIST, SUMMARY, TOTALS, cents, createReportOwner, euros} from '../../utils/report-utils';
import {
	createHousehold,
	createSeptemberOwner,
	listedAmount,
	removeDates,
	undatedRow,
} from '../../utils/summary-household';

const DAY_TOTALS = `${LIST}/day-totals`;
const REVIEW_COUNTS = `${LIST}/review-counts`;
const OCTOBER = {month: '2026-10', asOf: '2026-10-18'};

async function expectCategoriesReconcile(
	agent: TestAgent,
	summary: {through: string; categories: Array<Record<string, unknown>>},
	from: string,
) {
	for (const {category, spending, count} of summary.categories) {
		expect(
			await listedAmount(agent, 'SPENDING', from, summary.through, {'filter[categories][]': String(category)}),
		).toEqual({
			amount: spending,
			count,
		});
	}
}

async function expectTotalsMatchList(agent: TestAgent, filter: Record<string, string>) {
	const {body: totals} = await agent.get(TOTALS).query(filter).expect(200);
	const rows: BankTransactionsResponse['transactions'] = [];
	let total = 0;
	for (let pageIndex = 0; ; pageIndex++) {
		const {body} = await agent
			.get(LIST)
			.query({...filter, 'pagination[pageSize]': 5, 'pagination[pageIndex]': pageIndex})
			.expect(200);
		const page = body as BankTransactionsResponse;
		rows.push(...page.transactions);
		total = page.total;
		if (rows.length >= total) break;
	}
	const counted = rows.filter((row) => row.cashFlowTreatment !== 'INTERNAL' && !row.bankAccountHidden);
	const isSpending = (row: (typeof rows)[number]) => row.creditDebitIndicator === 'DBIT' || row.category === 'REFUND';
	const sum = (included: typeof counted) =>
		included.reduce((sum, {amountInBaseCurrency}) => sum + cents(amountInBaseCurrency ?? '0'), 0);
	const spending = -sum(counted.filter(isSpending));
	const income = sum(counted.filter((row) => !isSpending(row)));
	expect(totals).toMatchObject({
		baseCurrency: 'EUR',
		count: total,
		spending: euros(spending),
		income: euros(income),
		net: euros(income - spending),
		excluded: {missingBaseAmount: counted.filter((row) => row.amountInBaseCurrency === null).length},
	});
}

describe('Bank transaction summary', () => {
	it('summarizes spending, income and pace for a month against the complete months before it, leaving out hidden accounts and internal movements', async () => {
		const {agent} = await createHousehold();
		const response = await agent.get(SUMMARY).query(OCTOBER).expect(200);
		const body = response.body;

		expect(body).toMatchObject({
			month: '2026-10',
			through: '2026-10-18',
			daysInMonth: 31,
			baseCurrency: 'EUR',
			totals: {spending: '79.60', income: '2000.00', net: '1920.40', ownTransfers: '100.00'},
			excluded: {missingBaseAmount: 1},
		});
		expect(body.daily).toHaveLength(18);
		expect(body.daily.slice(0, 7)).toEqual([
			{day: 1, spending: '12.30', cumulative: '12.30'},
			{day: 2, spending: '11.60', cumulative: '23.90'},
			{day: 3, spending: '7.70', cumulative: '31.60'},
			{day: 4, spending: '0.00', cumulative: '31.60'},
			{day: 5, spending: '50.00', cumulative: '81.60'},
			{day: 6, spending: '-5.00', cumulative: '76.60'},
			{day: 7, spending: '3.00', cumulative: '79.60'},
		]);
		expect(body.daily[17]).toEqual({day: 18, spending: '0.00', cumulative: '79.60'});

		expect(body.baseline).toMatchObject({
			months: ['2026-07', '2026-08', '2026-09'],
			spendingByThrough: '36.67',
			spendingRangeByThrough: {low: '20.00', high: '60.00'},
			incomeByThrough: '333.33',
		});
		expect(body.baseline.daily).toHaveLength(31);
		expect(body.baseline.daily[17]).toEqual({day: 18, average: '36.67', low: '20.00', high: '60.00'});
		expect(body.baseline.daily[30]).toEqual({day: 31, average: '175.00', low: '75.00', high: '330.00'});

		expect(body.categories).toEqual([
			{category: 'TRANSFER_OUT', spending: '50.00', count: 1, baselineAverage: '20.00'},
			{category: 'GROCERIES', spending: '31.60', count: 3, baselineAverage: '16.67'},
			{category: 'UNCATEGORIZED', spending: '3.00', count: 1, baselineAverage: null},
			{category: 'REFUND', spending: '-5.00', count: 1, baselineAverage: null},
		]);
	});

	it.each<[string, Record<string, string>]>([
		['no filter', {}],
		['dates', {'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-18'}],
		['a search in any case', {'filter[search]': 'eXample filter'}],
		[
			'a search, a date and a category together',
			{
				'filter[search]': 'Example filter',
				'filter[date][from]': '2026-10-01',
				'filter[categories][]': 'GROCERIES',
			},
		],
		['a category source', {'filter[categorySources][]': 'AI'}],
		['a financial event', {'filter[financialEventTypes][]': 'CURRENCY_EXCHANGE'}],
		['a categorization status', {'filter[categoryStatuses][]': 'FAILED'}],
		['a category', {'filter[categories][]': 'GROCERIES'}],
		['a cash flow', {'filter[cashFlows][]': 'INTERNAL'}],
		['a missing base amount', {'filter[baseAmount]': 'MISSING'}],
		['uncategorized rows', {'filter[uncategorized]': 'true'}],
	])(
		'totals the filtered transaction list with %s, counting none of its hidden accounts’ rows',
		async (_case, filter) => {
			const {agent} = await createHousehold([
				bankRow('2026-10-11', '-6.00', {category: null, categoryStatus: 'FAILED'}),
			]);

			await expectTotalsMatchList(agent, filter);
		},
	);

	it('totals nothing for another owner’s account', async () => {
		const {agent} = await createHousehold();
		const {bankAccountId} = await createSeptemberOwner();

		const {body} = await agent.get(TOTALS).query({'filter[bankAccountIds][]': bankAccountId}).expect(200);

		expect(body).toMatchObject({count: 0, spending: '0.00', income: '0.00'});
		await expectTotalsMatchList(agent, {'filter[bankAccountIds][]': bankAccountId});
	});

	it('reconciles the summary’s totals and categories with the filtered totals and transaction list', async () => {
		const {agent} = await createHousehold();
		const {body: all} = await agent.get(TOTALS).expect(200);
		const paged = await agent.get(TOTALS).query({'pagination[pageSize]': 5, 'sort[by]': 'amount'}).expect(200);
		expect(paged.body).toEqual(all);

		const from = '2026-10-01';
		const {body: totals} = await agent
			.get(TOTALS)
			.query({'filter[date][from]': from, 'filter[date][to]': '2026-10-18'})
			.expect(200);
		expect(totals).toMatchObject({
			spending: '79.60',
			income: '2000.00',
			net: '1920.40',
			excluded: {missingBaseAmount: 1},
		});
		const {body: summary} = await agent.get(SUMMARY).query(OCTOBER).expect(200);

		expect((await listedAmount(agent, 'SPENDING', from, summary.through)).amount).toBe(summary.totals.spending);
		expect((await listedAmount(agent, 'INCOME', from, summary.through)).amount).toBe(summary.totals.income);
		await expectCategoriesReconcile(agent, summary, from);
	});

	it.each([
		['totals', TOTALS],
		['day totals', DAY_TOTALS],
	])('refuses an impossible date for the %s', async (_name, path) => {
		const {agent} = await createOwner();

		await agent.get(path).query({'filter[date][from]': '2026-02-30'}).expect(400);
	});

	it('totals each day with filtered rows, newest first, adding up to the filter’s totals', async () => {
		const {agent} = await createHousehold();
		const october = {'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-09'};
		const {body} = await agent.get(DAY_TOTALS).query(october).expect(200);

		expect(body).toEqual({
			baseCurrency: 'EUR',
			days: [
				{date: '2026-10-09', spending: '0.00', income: '0.00', net: '0.00', count: 3},
				{date: '2026-10-08', spending: '0.00', income: '2000.00', net: '2000.00', count: 2},
				{date: '2026-10-07', spending: '3.00', income: '0.00', net: '-3.00', count: 1},
				{date: '2026-10-06', spending: '-5.00', income: '0.00', net: '5.00', count: 1},
				{date: '2026-10-05', spending: '50.00', income: '0.00', net: '-50.00', count: 1},
				{date: '2026-10-03', spending: '7.70', income: '0.00', net: '-7.70', count: 2},
				{date: '2026-10-02', spending: '11.60', income: '0.00', net: '-11.60', count: 1},
				{date: '2026-10-01', spending: '12.30', income: '0.00', net: '-12.30', count: 1},
			],
		});

		for (const filter of [
			{'filter[categories][]': 'GROCERIES'},
			{'filter[search]': 'Example filter'},
			{'filter[categories][]': 'UNCATEGORIZED'},
			{},
		]) {
			const query = {...filter, 'filter[date][from]': '2026-07-01', 'filter[date][to]': '2026-10-31'};
			const [{body: days}, {body: totals}, {body: listed}] = await Promise.all([
				agent.get(DAY_TOTALS).query(query).expect(200),
				agent.get(TOTALS).query(query).expect(200),
				agent
					.get(LIST)
					.query({...query, 'pagination[pageSize]': 100})
					.expect(200),
			]);
			const {transactions} = listed as BankTransactionsResponse;
			expect(transactions.length).toBeGreaterThan(0);
			expect((days as BankTransactionDayTotals).days.map(({date, count}) => ({date, count}))).toEqual(
				[...new Set(transactions.map(({date}) => date))].map((date) => ({
					date,
					count: transactions.filter((row) => row.date === date).length,
				})),
			);
			const sum = (field: 'spending' | 'income') =>
				euros((days as BankTransactionDayTotals).days.reduce((total, day) => total + cents(day[field]), 0));
			expect({spending: sum('spending'), income: sum('income')}).toEqual({
				spending: totals.spending,
				income: totals.income,
			});
		}
	});

	it('totals the days of the asking owner only', async () => {
		await createHousehold();
		const {agent} = await createSeptemberOwner();

		const {body} = await agent
			.get(DAY_TOTALS)
			.query({'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-09'})
			.expect(200);

		expect(body).toEqual({
			baseCurrency: 'EUR',
			days: [{date: '2026-10-02', spending: '999.00', income: '0.00', net: '-999.00', count: 1}],
		});
	});

	it('names no currency for the day totals of an owner without a main currency', async () => {
		const {agent} = await createOwnerWithoutMainCurrency({transactions: [bankRow('2026-10-02', '-9.00')]});

		const {body} = await agent
			.get(DAY_TOTALS)
			.query({'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-09'})
			.expect(200);

		expect(body).toEqual({
			baseCurrency: null,
			days: [{date: '2026-10-02', spending: '0.00', income: '0.00', net: '0.00', count: 1}],
		});
	});

	it('keys rows the AI could not place, refund debits and booked amounts like the list on the first of a month', async () => {
		const {agent} = await createHousehold([
			bankRow('2026-11-01', '-4.00', {category: 'NEEDS_REVIEW'}),
			bankRow('2026-11-01', '-2.00', {category: 'REFUND'}),
			bankRow('2026-11-01', '-1.50'),
			bankRow('2026-11-01', '10.00', {category: 'INCOME'}),
			bankRow('2026-11-02', '-99.00'),
		]);

		const {body: summary} = await agent.get(SUMMARY).query({month: '2026-11', asOf: '2026-11-01'}).expect(200);

		expect(summary).toMatchObject({
			through: '2026-11-01',
			totals: {spending: '7.50', income: '10.00', net: '2.50'},
			baseline: {months: ['2026-07', '2026-08', '2026-09', '2026-10']},
		});
		expect(summary.daily).toEqual([{day: 1, spending: '7.50', cumulative: '7.50'}]);
		expect(summary.categories).toEqual([
			{category: 'UNCATEGORIZED', spending: '4.00', count: 1, baselineAverage: null},
			{category: 'SHOPPING', spending: '1.50', count: 1, baselineAverage: '0.00'},
			{category: 'REFUND', spending: '2.00', count: 1, baselineAverage: null},
		]);
		expect((await listedAmount(agent, 'INCOME', '2026-11-01', summary.through)).amount).toBe('10.00');
		await expectCategoriesReconcile(agent, summary, '2026-11-01');
	});

	it('compares with nothing under two complete months, and leaves out another owner’s rows', async () => {
		await createHousehold();
		const {agent} = await createSeptemberOwner();
		const {body} = await agent.get(SUMMARY).query(OCTOBER).expect(200);

		expect(body.totals.spending).toBe('999.00');
		expect(body.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(body.categories).toEqual([{category: 'GROCERIES', spending: '999.00', count: 1, baselineAverage: null}]);
	});

	it.each(['2026-10-18', '2026-10-25', '2026-11-03'])(
		'compares with the newest six complete months, by the last covered day of a month whose data stops inside it, as of %s',
		async (asOf) => {
			const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
			const {agent} = await createReportOwner([
				bankRow('2026-02-20', '-5.00', {category: 'GROCERIES'}),
				bankRow('2026-03-01', '-900.00', {category: 'GROCERIES'}),
				...months.flatMap((month) => [
					bankRow(`${month}-18`, '-20.00', {category: 'GROCERIES'}),
					bankRow(`${month}-19`, '-30.00', {category: 'GROCERIES'}),
				]),
				bankRow('2026-04-02', '-60.00', {category: 'GROCERIES'}),
				bankRow('2026-10-02', '-10.00', {category: 'GROCERIES'}),
			]);

			const {body} = await agent.get(SUMMARY).query({month: '2026-10', asOf}).expect(200);

			expect(body).toMatchObject({through: '2026-10-18', totals: {spending: '10.00'}});
			expect(body.daily).toHaveLength(18);
			expect(body.baseline).toMatchObject({months, spendingByThrough: '30.00'});
			expect(body.categories).toEqual([
				{category: 'GROCERIES', spending: '10.00', count: 1, baselineAverage: '30.00'},
			]);
		},
	);

	describe('with days missing inside a month', () => {
		const createOwnerCovered = (syncCoveredFrom: string, syncCoveredThrough: string) =>
			createReportOwner(
				['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].map((month) =>
					bankRow(`${month}-05`, '-20.00', {category: 'GROCERIES'}),
				),
				{syncCoveredFrom, syncCoveredThrough, transactionsFetchedThrough: syncCoveredThrough},
			);

		it('compares that month with nothing and leaves it out of later comparisons', async () => {
			const {agent} = await createOwnerCovered('2026-08-10', '2026-10-18');
			const read = async (month: string) =>
				(await agent.get(SUMMARY).query({month, asOf: '2026-10-18'}).expect(200)).body;

			expect(await read('2026-08')).toMatchObject({
				through: '2026-08-31',
				totals: {spending: '20.00'},
				baseline: {months: [], spendingByThrough: null},
				categories: [{category: 'GROCERIES', baselineAverage: null}],
			});
			expect((await read('2026-09')).baseline.months).toEqual(['2026-05', '2026-06', '2026-07']);
		});

		it('compares that month with nothing when its data also stops inside it', async () => {
			const {agent} = await createOwnerCovered('2026-08-10', '2026-08-20');

			const {body} = await agent.get(SUMMARY).query({month: '2026-08', asOf: '2026-10-18'}).expect(200);

			expect(body).toMatchObject({through: '2026-08-20', baseline: {months: []}});
		});
	});

	it('counts and compares nothing in a month no data has come in for', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactionsFetchedThrough: '2026-09-30',
							transactions: [
								bankRow('2026-07-01', '-20.00', {category: 'GROCERIES'}),
								bankRow('2026-09-10', '-30.00', {category: 'GROCERIES'}),
							],
						},
					],
				},
			],
		});
		const [{id: bankAccountId}] = bankData[0].bankAccounts;

		const {body} = await agent.get(SUMMARY).query(OCTOBER).expect(200);

		expect(body).toEqual({
			month: '2026-10',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: null,
			daysInMonth: 31,
			baseCurrency: 'EUR',
			totals: {spending: null, income: null, net: null, ownTransfers: null},
			excluded: {missingBaseAmount: 0},
			daily: [],
			baseline: {
				months: [],
				periods: [],
				daily: [],
				spendingByThrough: null,
				spendingRangeByThrough: null,
				incomeByThrough: null,
			},
			categories: [],
			comparisons: {previous: null, lastYear: null},
			scope: {
				bankAccountIds: [bankAccountId],
				from: '2026-10-01',
				through: null,
				heldBackBy: [{bankAccountId, coveredThrough: '2026-09-30'}],
				outOfDate: [],
				newAccounts: [],
				laterAccounts: [],
				missingDays: [],
			},
		});
	});

	it('compares a past month with whole earlier months, including their 31st', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent.get(SUMMARY).query({month: '2026-09', asOf: '2026-10-18'}).expect(200);

		expect(body).toMatchObject({through: '2026-09-30', daysInMonth: 30, totals: {spending: '75.00'}});
		expect(body.daily).toHaveLength(30);
		expect(body.baseline).toMatchObject({
			months: ['2026-07', '2026-08'],
			spendingByThrough: '225.00',
			spendingRangeByThrough: {low: '120.00', high: '330.00'},
			incomeByThrough: '500.00',
		});
		expect(body.baseline.daily[29]).toEqual({day: 30, average: '75.00', low: '30.00', high: '120.00'});
		expect(body.categories).toEqual([
			{category: 'TRANSFER_OUT', spending: '60.00', count: 1, baselineAverage: '0.00'},
			{category: 'GROCERIES', spending: '15.00', count: 1, baselineAverage: '75.00'},
		]);
	});

	it('keeps same-day comparisons on the last day of the current month', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent.get(SUMMARY).query({month: '2026-09', asOf: '2026-09-30'}).expect(200);
		expect(body.baseline).toMatchObject({
			spendingByThrough: '75.00',
			spendingRangeByThrough: {low: '30.00', high: '120.00'},
		});
	});

	it('includes every day of longer baseline months when viewing completed February', async () => {
		const {agent} = await createHousehold([
			bankRow('2027-01-28', '-10.00', {category: 'GROCERIES'}),
			bankRow('2027-01-31', '-90.00', {category: 'GROCERIES'}),
			bankRow('2027-01-31', '300.00', {category: 'INCOME'}),
			bankRow('2027-02-01', '-15.00', {category: 'GROCERIES'}),
		]);

		const {body} = await agent.get(SUMMARY).query({month: '2027-02', asOf: '2027-03-01'}).expect(200);
		expect(body.baseline).toMatchObject({
			months: ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'],
			spendingByThrough: '264.10',
			spendingRangeByThrough: {low: '0.00', high: '1079.60'},
			incomeByThrough: '383.33',
		});
		expect(body.baseline.daily[27]).toEqual({day: 28, average: '196.60', low: '0.00', high: '1079.60'});
		expect(body.categories).toEqual([
			{category: 'GROCERIES', spending: '15.00', count: 1, baselineAverage: '196.10'},
		]);
	});

	it('compares with nothing before the first booked transaction', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent.get(SUMMARY).query({month: '2026-07', asOf: '2026-10-18'}).expect(200);

		expect(body.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(body.categories).toEqual([{category: 'GROCERIES', spending: '120.00', count: 2, baselineAverage: null}]);
	});

	it.each([
		['a missing month', {asOf: '2026-10-18'}],
		['a month out of range', {month: '2026-13', asOf: '2026-10-18'}],
		['a malformed month', {month: '2026-1', asOf: '2026-10-18'}],
		['a two-digit year', {month: '0050-04', asOf: '2026-10-18'}],
		['a missing day', {month: '2026-10'}],
		['an impossible day', {month: '2026-10', asOf: '2026-02-30'}],
		['a month after the given day', {month: '2026-11', asOf: '2026-10-18'}],
	])('rejects %s', async (_case, query) => {
		const {agent} = await createOwner();
		await agent.get(SUMMARY).query(query).expect(400);
	});

	it('explains why a month after the given day is rejected', async () => {
		const {agent} = await createOwner();
		const {body} = await agent.get(SUMMARY).query({month: '2026-11', asOf: '2026-10-31'}).expect(400);
		expect(body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'month', rule: "The summary month can't start after the given date."}],
		});
	});

	it('counts uncategorized transactions across all months, each count opening a list of that many rows', async () => {
		const {agent, moreIds} = await createHousehold([
			{
				...undatedRow('-6.00'),
				currency: 'CHF',
				category: null,
				categoryStatus: 'FAILED',
				categorySource: undefined,
			},
			bankRow('2026-07-15', '-5.00', {category: 'NEEDS_REVIEW'}),
			bankRow('2026-08-03', '-7.00', {category: null, categoryStatus: 'PROCESSING'}),
		]);
		await removeDates(moreIds[0]);
		const newestUncategorizedAt = new Date('2099-01-02T08:00:00Z');
		const rows = bankingRepositories().transactionRows;
		await rows.update({id: moreIds.at(-2)}, {createdAt: newestUncategorizedAt});
		await rows.update({id: moreIds.at(-1)}, {createdAt: new Date('2099-01-03T08:00:00Z')});
		const {agent: other} = await createSeptemberOwner([bankRow('2026-08-03', '-8.00', {category: 'NEEDS_REVIEW'})]);

		const {body} = await agent.get(REVIEW_COUNTS).expect(200);
		expect(body).toEqual({
			needsReview: 1,
			categorizationFailed: 1,
			categorizing: 2,
			missingBaseAmount: 2,
			uncategorized: 2,
			waiting: 0,
			waitingUntil: null,
			waitingLast: null,
			uncategorizedNewestAt: newestUncategorizedAt.toISOString(),
		});

		const {waitingUntil, waitingLast, uncategorizedNewestAt, ...listedCounts} = body as BankTransactionReviewCounts;
		const listTotal = async (filter: Record<string, string | string[]>, reader = agent) =>
			(await reader.get(LIST).query(filter).expect(200)).body.total;
		expect({
			uncategorized: await listTotal({'filter[uncategorized]': 'true'}),
			waiting: await listTotal({'filter[waiting]': 'true'}),
			needsReview: await listTotal({'filter[categories][]': 'NEEDS_REVIEW'}),
			categorizationFailed: await listTotal({'filter[categoryStatuses][]': 'FAILED'}),
			categorizing: await listTotal({'filter[categoryStatuses][]': 'CATEGORIZING'}),
			missingBaseAmount: await listTotal({
				'filter[baseAmount]': 'MISSING',
				'filter[cashFlows][]': ['SPENDING', 'INCOME'],
			}),
		} satisfies Omit<
			BankTransactionReviewCounts,
			'waitingUntil' | 'waitingLast' | 'uncategorizedNewestAt'
		>).toEqual(listedCounts);
		const {body: totals} = await agent.get(TOTALS).query({'filter[uncategorized]': 'true'}).expect(200);
		expect(totals.count).toBe(body.uncategorized);
		expect(await listTotal({'filter[needsAttention]': 'true'})).toBe(2);
		const {body: otherCounts} = await other.get(REVIEW_COUNTS).expect(200);
		expect(otherCounts.uncategorized).toBe(1);
		expect(await listTotal({'filter[uncategorized]': 'true'}, other)).toBe(1);
		await agent.get(LIST).query({'filter[uncategorized]': 'false'}).expect(400);
	});
});
