import {INestApplication} from '@nestjs/common';
import type {
	BankTransaction,
	BankTransactionCashFlow,
	MerchantGroupPeriods,
	ReportScope,
	ScopedBankBalanceTrend,
	ScopedBankTransactionBreakdown,
	ScopedBankTransactionCashFlow,
	ScopedBankTransactionSummary,
	ScopedBankTransactionsResponse,
	ScopedMerchantGroupPeriods,
	ScopedMerchantRanking,
	ScopedOneOffPurchases,
	ScopedPeriodSpending,
	ScopedSpendingPace,
	ScopedStandsOut,
	ScopedTagSpending,
	Tag,
} from '@wisp/contracts';
import {CUSTOM_PERIOD_RANGE, REPORT_CUSTOM_PERIOD_LENGTH} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {PERIOD_SPENDING_FUTURE_PERIOD, rangeTooLong} from '@modules/banking/api/constants/banking-messages.constants';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const LIST = '/bank-transactions';
const AS_OF = '2026-10-18';
const SCOPE = {'scope[countThrough]': 'commonCoveredDay'};
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const USUAL_MONTHS = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];
const USUAL_MONTH_STARTS = USUAL_MONTHS.map((month) => `${month}-25`);

const euros = (cents: number) => (cents / 100).toFixed(2);
const day = (month: number, dayOfMonth: number) =>
	`2026-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;

describe('Report periods', () => {
	let app: INestApplication;
	let agent: TestAgent;

	beforeAll(async () => {
		app = getApp();
		const fixtures = new BankingFixtures(app);
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		agent = owner.agent;
		await fixtures.bankAccounts.update(
			{id: owner.bankAccount.id},
			{
				transactionsFetchedThrough: AS_OF,
				currentBalanceAmount: '1000.00',
				balanceUpdatedAt: new Date(`${AS_OF}T12:00:00Z`),
			},
		);
		const shop = {description: 'Example Shop', merchantKey: 'EXPENSE:example shop'};
		const [, , trip] = await fixtures.createTransactions(owner.bankAccount, [
			bookedRow('2026-01-02', '-1.00', {category: 'GROCERIES'}),
			bookedRow('2026-01-24', '-1.00', {category: 'GROCERIES'}),
			bookedRow('2026-10-14', '-7.00', {category: 'EATING_OUT'}),
			bookedRow('2026-09-18', '-0.60', {category: 'GROCERIES'}),
			...MONTHS.slice(1).map((month) => bookedRow(day(month, 24), `-${month}.00`, {category: 'GROCERIES'})),
			...MONTHS.map((month) => bookedRow(day(month, 25), `-${month * 10}.00`, {category: 'SHOPPING', ...shop})),
		]);
		const {id: tagId} = (await agent.post('/tags').send({name: 'Trip'}).expect(201)).body as Tag;
		await agent
			.put(`${LIST}/${trip.id}/tags`)
			.send({tagIds: [tagId]})
			.expect(200);
		await agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);
	});

	async function get<T>(path: string, query: object): Promise<T> {
		return (await agent.get(path).query(query).expect(200)).body as T;
	}

	async function listed(query: object): Promise<{spent: string; scope: ReportScope}> {
		const rows: BankTransaction[] = [];
		for (let pageIndex = 0; ; pageIndex++) {
			const page = await get<ScopedBankTransactionsResponse>(LIST, {
				...query,
				pagination: {pageIndex, pageSize: 5},
			});
			rows.push(...page.transactions);
			if (rows.length >= page.total) {
				const cents = rows.map(({amountInBaseCurrency}) => Math.round(Number(amountInBaseCurrency) * 100));
				const spent = -cents.filter((amount) => amount < 0).reduce((total, amount) => total + amount, 0);
				return {spent: euros(spent), scope: page.scope};
			}
		}
	}

	async function spentInList(from: string, to: string): Promise<string> {
		return (await listed({asOf: AS_OF, ...SCOPE, filter: {date: {from, to}}})).spent;
	}

	const MONTHS_FROM_JUNE = {interval: 'month', from: '2026-06-01', to: AS_OF, asOf: AS_OF, ...SCOPE};

	it('charts each month from the 25th, each adding up to the list', async () => {
		const cashFlow = await get<ScopedBankTransactionCashFlow>(`${LIST}/cash-flow`, MONTHS_FROM_JUNE);

		expect(cashFlow.periods.map(({start, end, complete, spending}) => ({start, end, complete, spending}))).toEqual([
			{start: '2026-05-25', end: '2026-06-24', complete: true, spending: '56.00'},
			{start: '2026-06-25', end: '2026-07-24', complete: true, spending: '67.00'},
			{start: '2026-07-25', end: '2026-08-24', complete: true, spending: '78.00'},
			{start: '2026-08-25', end: '2026-09-24', complete: true, spending: '89.60'},
			{start: '2026-09-25', end: AS_OF, complete: false, spending: '97.00'},
		]);
		expect(cashFlow.scope).toMatchObject({from: '2026-05-25', through: AS_OF});
		for (const {start, end, spending} of cashFlow.periods) expect(await spentInList(start, end)).toBe(spending);
	});

	it('breaks each month from the 25th down by category, adding up to the list', async () => {
		const breakdown = await get<ScopedBankTransactionBreakdown>(`${LIST}/breakdown`, {
			...MONTHS_FROM_JUNE,
			by: 'category',
		});

		expect(breakdown.periods.map(({start, end, total}) => ({start, end, total}))).toEqual([
			{start: '2026-05-25', end: '2026-06-24', total: '56.00'},
			{start: '2026-06-25', end: '2026-07-24', total: '67.00'},
			{start: '2026-07-25', end: '2026-08-24', total: '78.00'},
			{start: '2026-08-25', end: '2026-09-24', total: '89.60'},
			{start: '2026-09-25', end: AS_OF, total: '97.00'},
		]);
		expect(breakdown.periods.at(-1)?.parts).toMatchObject([
			{key: 'SHOPPING', amount: '90.00'},
			{key: 'EATING_OUT', amount: '7.00'},
		]);
		expect(breakdown.periods.at(-2)?.parts).toMatchObject([
			{key: 'SHOPPING', amount: '80.00'},
			{key: 'GROCERIES', amount: '9.60'},
		]);
		for (const {start, end, total} of breakdown.periods) expect(await spentInList(start, end)).toBe(total);
	});

	it('counts this month’s summary from the 25th through the last covered day, against the same days of earlier months', async () => {
		const summary = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, {
			month: '2026-09',
			asOf: AS_OF,
			...SCOPE,
		});
		const inScope = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, {
			asOf: AS_OF,
			...SCOPE,
			'scope[interval]': 'month',
			'scope[period]': '2026-10-01',
		});

		expect(inScope).toEqual({
			...summary,
			interval: 'month',
			start: '2026-09-25',
			end: '2026-10-24',
			baseline: {...summary.baseline, periods: USUAL_MONTH_STARTS},
		});
		expect(summary).toMatchObject({
			month: '2026-09',
			through: AS_OF,
			daysInMonth: 30,
			totals: {spending: '97.00'},
			baseline: {months: USUAL_MONTHS, spendingByThrough: '55.00'},
			categories: [
				{category: 'SHOPPING', spending: '90.00', baselineAverage: '55.00'},
				{category: 'EATING_OUT', spending: '7.00', baselineAverage: '0.00'},
			],
			scope: {from: '2026-09-25', through: AS_OF},
		});
		expect(summary.daily).toHaveLength(24);
		expect(summary.daily[0]).toEqual({day: 1, spending: '90.00', cumulative: '90.00'});
		expect(summary.daily[19]).toEqual({day: 20, spending: '7.00', cumulative: '97.00'});
		expect(await spentInList('2026-09-25', AS_OF)).toBe('97.00');
	});

	it('paces this month from the 25th against the usual months', async () => {
		const pace = await get<ScopedSpendingPace>(`${LIST}/spending-pace`, {asOf: AS_OF, ...SCOPE});

		expect(pace).toMatchObject({
			month: '2026-09',
			daysInMonth: 30,
			lastCoveredDay: AS_OF,
			spending: '97.00',
			usual: {months: USUAL_MONTHS, byLastCoveredDay: '55.00', month: '61.60'},
			scope: {from: '2026-09-25', through: AS_OF},
		});
		expect(pace.daily).toHaveLength(24);
	});

	it('names what stands out in the month that started on the 25th', async () => {
		const standsOut = await get<ScopedStandsOut>(`${LIST}/stands-out`, {asOf: AS_OF, ...SCOPE});

		expect(standsOut).toMatchObject({month: '2026-09', scope: {from: '2026-09-25', through: AS_OF}});
		expect(standsOut.items).toMatchObject([
			{kind: 'CATEGORY_ABOVE', category: 'SHOPPING', spending: '90.00', usual: '55.00', through: AS_OF},
			{kind: 'CATEGORY_ABOVE', category: 'EATING_OUT', spending: '7.00', usual: '0.00', through: AS_OF},
			{kind: 'ONE_OFF', transaction: {date: '2026-09-25', amountInBaseCurrency: '-90.00'}},
		]);
	});

	it('compares a month with the same days of the six complete months before it and the one before', async () => {
		const spending = await get<ScopedPeriodSpending>(`${LIST}/period-spending`, {
			interval: 'month',
			period: '2026-10-01',
			asOf: AS_OF,
			...SCOPE,
		});

		expect(spending).toMatchObject({
			interval: 'month',
			start: '2026-09-25',
			end: '2026-10-24',
			through: AS_OF,
			total: {spending: '97.00', usual: '55.00', previous: '80.00', lastYear: null},
		});
		expect(spending.comparisons.usual?.periods).toEqual(USUAL_MONTHS.map((month) => `${month}-25`));
		expect(spending.comparisons.previous?.periods).toEqual(['2026-08-25']);
	});

	it('compares a running quarter with the complete ones before it over as many days, by category', async () => {
		const quarter = await get<ScopedPeriodSpending>(`${LIST}/period-spending`, {
			interval: 'quarter',
			period: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(quarter).toMatchObject({
			interval: 'quarter',
			start: '2026-07-25',
			end: '2026-10-24',
			through: AS_OF,
			total: {spending: '264.60', usual: '113.00', previous: '161.00', lastYear: null},
			categories: [
				{category: 'SHOPPING', spending: '240.00', usual: '105.00', previous: '150.00', lastYear: null},
				{category: 'GROCERIES', spending: '17.60', usual: '8.00', previous: '11.00', lastYear: null},
				{category: 'EATING_OUT', spending: '7.00', usual: '0.00', previous: '0.00', lastYear: null},
			],
		});
		expect(quarter.comparisons.usual?.periods).toEqual(['2026-01-25', '2026-04-25']);
	});

	it('ranks a quarter’s merchants against the complete quarters before it', async () => {
		const ranking = await get<ScopedMerchantRanking>('/merchants/ranking', {
			interval: 'quarter',
			period: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(ranking).toMatchObject({start: '2026-07-25', end: '2026-10-24', spending: '240.00'});
		expect(ranking.merchants).toEqual([
			expect.objectContaining({spending: '240.00', usual: '105.00', previous: '150.00'}),
		]);
	});

	it.each([
		[
			'quarters',
			'quarter',
			[
				{start: '2026-01-25', end: '2026-04-24', spending: '69.00'},
				{start: '2026-04-25', end: '2026-07-24', spending: '168.00'},
				{start: '2026-07-25', end: AS_OF, spending: '264.60'},
			],
		],
		['years', 'year', [{start: '2026-01-25', end: AS_OF, spending: '501.60'}]],
	])('charts %s made of months from the 25th, each adding up to the list', async (_kind, interval, expected) => {
		const cashFlow = await get<ScopedBankTransactionCashFlow>(`${LIST}/cash-flow`, {
			interval,
			from: '2026-03-01',
			to: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(cashFlow.periods.map(({start, end, spending}) => ({start, end, spending}))).toEqual(expected);
		for (const {start, end, spending} of cashFlow.periods) expect(await spentInList(start, end)).toBe(spending);
	});

	it('compares a week’s categories with the six whole weeks before it', async () => {
		const week = await get<ScopedPeriodSpending>(`${LIST}/period-spending`, {
			interval: 'week',
			period: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(week).toMatchObject({
			interval: 'week',
			start: '2026-10-12',
			end: AS_OF,
			total: {spending: '7.00', usual: '16.60', previous: '0.00', lastYear: null},
			categories: [{category: 'EATING_OUT', spending: '7.00', usual: '0.00', previous: '0.00'}],
		});
		expect(week.comparisons.usual?.periods).toEqual([
			'2026-08-31',
			'2026-09-07',
			'2026-09-14',
			'2026-09-21',
			'2026-09-28',
			'2026-10-05',
		]);
		expect(week.unspentCategories).toEqual(
			expect.arrayContaining([
				{category: 'SHOPPING', spending: '0.00', usual: '15.00', previous: '0.00', lastYear: null},
				{category: 'GROCERIES', spending: '0.00', usual: '1.60', previous: '0.00', lastYear: null},
			]),
		);
	});

	it('breaks weeks down from Monday', async () => {
		const weeks = await get<ScopedBankTransactionBreakdown>(`${LIST}/breakdown`, {
			interval: 'week',
			by: 'category',
			from: '2026-09-23',
			to: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(weeks.periods.map(({start, total}) => ({start, total}))).toEqual([
			{start: '2026-09-21', total: '99.00'},
			{start: '2026-09-28', total: '0.00'},
			{start: '2026-10-05', total: '0.00'},
			{start: '2026-10-12', total: '7.00'},
		]);
	});

	const CUSTOM = {interval: 'custom', period: '2026-09-25', to: '2026-10-14', asOf: AS_OF, ...SCOPE};

	it('compares a custom range only with the range as long just before it', async () => {
		const spending = await get<ScopedPeriodSpending>(`${LIST}/period-spending`, CUSTOM);

		expect(spending).toMatchObject({
			interval: 'custom',
			start: '2026-09-25',
			end: '2026-10-14',
			through: '2026-10-14',
			total: {spending: '97.00', usual: null, previous: '9.60', lastYear: null},
			comparisons: {usual: null, previous: {periods: ['2026-09-05'], wholePeriod: '9.60'}, lastYear: null},
		});
		expect(await spentInList('2026-09-25', '2026-10-14')).toBe('97.00');
		expect(await spentInList('2026-09-05', '2026-09-24')).toBe('9.60');
	});

	it('adds up a custom range’s tagged spending', async () => {
		const tags = await get<ScopedTagSpending>('/tags/spending', CUSTOM);

		expect(tags).toMatchObject({start: '2026-09-25', end: '2026-10-14', tagged: '7.00'});
		expect(tags.tags).toEqual([expect.objectContaining({name: 'Trip', spending: '7.00', previous: '0.00'})]);
	});

	it('picks a custom range’s one-off purchases', async () => {
		const oneOffs = await get<ScopedOneOffPurchases>(`${LIST}/one-off-purchases`, CUSTOM);

		expect(oneOffs).toMatchObject({interval: 'custom', start: '2026-09-25', end: '2026-10-14'});
		expect(oneOffs.purchases.map(({date, amountInBaseCurrency}) => [date, amountInBaseCurrency])).toEqual([
			['2026-09-25', '-90.00'],
			['2026-10-14', '-7.00'],
		]);
	});

	it.each([
		[
			'month',
			[
				{start: '2026-07-25', end: '2026-08-24'},
				{start: '2026-08-25', end: '2026-09-24'},
				{start: '2026-09-25', end: AS_OF},
			],
		],
		['quarter', [{start: '2026-07-25', end: AS_OF}]],
	])('ends each balance at the end of a %s made of months from the 25th', async (interval, expected) => {
		const trend = await get<ScopedBankBalanceTrend>(`${LIST}/balance-trend`, {
			interval,
			from: '2026-07-26',
			to: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});

		expect(trend.periods.map(({start, end}) => ({start, end}))).toEqual(expected);
	});

	it('totals a merchant per calendar quarter in its history', async () => {
		const ranking = await get<ScopedMerchantRanking>('/merchants/ranking', {
			interval: 'year',
			period: AS_OF,
			asOf: AS_OF,
			...SCOPE,
		});
		const history = await get<MerchantGroupPeriods>(`/merchants/${ranking.merchants[0].id}/periods`, {
			interval: 'quarter',
			from: '2026-01-01',
			to: AS_OF,
			asOf: AS_OF,
		});

		expect(history.periods.map(({start, end, spent}) => ({start, end, spent}))).toEqual([
			{start: '2026-01-01', end: '2026-03-31', spent: '60.00'},
			{start: '2026-04-01', end: '2026-06-30', spent: '150.00'},
			{start: '2026-07-01', end: '2026-09-30', spent: '240.00'},
			{start: '2026-10-01', end: AS_OF, spent: '0.00'},
		]);
	});

	it('starts a month on the last day of a month too short for the start day', async () => {
		const fixtures = new BankingFixtures(app);
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: owner.bankAccount.id}, {transactionsFetchedThrough: '2026-04-10'});
		await fixtures.createTransactions(owner.bankAccount, [
			bookedRow('2026-01-30', '-1.00'),
			bookedRow('2026-02-27', '-2.00'),
			bookedRow('2026-02-28', '-4.00'),
			bookedRow('2026-03-30', '-8.00'),
			bookedRow('2026-03-31', '-16.00'),
		]);
		await owner.agent.patch('/accounts/me').send({monthStartDay: 31}).expect(200);

		const {body: cashFlow} = (await owner.agent
			.get(`${LIST}/cash-flow`)
			.query({interval: 'month', from: '2026-02-15', to: '2026-04-10', asOf: '2026-04-10', ...SCOPE})
			.expect(200)) as {body: ScopedBankTransactionCashFlow};

		expect(cashFlow.periods.map(({start, end, spending}) => ({start, end, spending}))).toEqual([
			{start: '2026-01-31', end: '2026-02-27', spending: '2.00'},
			{start: '2026-02-28', end: '2026-03-30', spending: '12.00'},
			{start: '2026-03-31', end: '2026-04-10', spending: '16.00'},
		]);
	});

	it('counts calendar months in a report without a scope', async () => {
		const cashFlow = await get<BankTransactionCashFlow>(`${LIST}/cash-flow`, {
			interval: 'month',
			from: '2026-09-01',
			to: AS_OF,
			asOf: AS_OF,
		});

		expect(cashFlow.periods.map(({start, end, spending}) => ({start, end, spending}))).toEqual([
			{start: '2026-09-01', end: '2026-09-30', spending: '99.60'},
			{start: '2026-10-01', end: AS_OF, spending: '7.00'},
		]);
	});

	it.each([
		['a custom range without its last day', {interval: 'custom', period: '2026-09-25'}],
		['a custom range ending before it starts', {interval: 'custom', period: '2026-09-25', to: '2026-09-24'}],
		['a month with a last day', {interval: 'month', period: '2026-09-25', to: '2026-10-14'}],
	])('refuses %s', async (_case, query) => {
		const response = await agent
			.get(`${LIST}/period-spending`)
			.query({...query, asOf: AS_OF, ...SCOPE})
			.expect(400);
		expect(response.body).toMatchObject({
			code: 'invalid_request',
			fields: expect.arrayContaining([expect.objectContaining({rule: CUSTOM_PERIOD_RANGE})]),
		});
	});

	describe('with the period in the scope', () => {
		const inScope = (interval: string, period: string, to?: string) => ({
			asOf: AS_OF,
			...SCOPE,
			'scope[interval]': interval,
			'scope[period]': period,
			...(to && {'scope[to]': to}),
		});
		const QUARTER = inScope('quarter', AS_OF);
		const QUARTER_DAYS = {interval: 'quarter', start: '2026-07-25', end: '2026-10-24'};
		const QUARTER_SCOPE = {from: '2026-07-25', through: AS_OF};

		it('answers the summary, pace, stands out and period spending for the scope’s quarter, adding up to the list', async () => {
			const summary = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, QUARTER);
			const pace = await get<ScopedSpendingPace>(`${LIST}/spending-pace`, QUARTER);
			const standsOut = await get<ScopedStandsOut>(`${LIST}/stands-out`, QUARTER);
			const spending = await get<ScopedPeriodSpending>(`${LIST}/period-spending`, QUARTER);

			expect(summary).toMatchObject({
				...QUARTER_DAYS,
				month: '2026-07',
				daysInMonth: 92,
				through: AS_OF,
				totals: {spending: '264.60'},
				baseline: {months: [], periods: ['2026-01-25', '2026-04-25'], spendingByThrough: '113.00'},
				scope: QUARTER_SCOPE,
			});
			expect(summary.daily).toHaveLength(86);
			expect(pace).toMatchObject({
				...QUARTER_DAYS,
				daysInMonth: 92,
				spending: '264.60',
				usual: {periods: ['2026-01-25', '2026-04-25'], byLastCoveredDay: '113.00'},
				scope: QUARTER_SCOPE,
			});
			expect(standsOut).toMatchObject({...QUARTER_DAYS, scope: QUARTER_SCOPE});
			expect(standsOut.items).toMatchObject([{kind: 'ONE_OFF', transaction: {date: '2026-09-25'}}]);
			expect(spending).toMatchObject({...QUARTER_DAYS, total: {spending: '264.60', usual: '113.00'}});
			for (const read of [summary, pace]) {
				expect(read.comparisons).toEqual({
					previous: {
						start: spending.comparisons.previous!.periods[0],
						end: '2026-07-24',
						daily: expect.any(Array),
						byThrough: spending.total.previous,
						total: spending.comparisons.previous!.wholePeriod,
					},
					lastYear: null,
				});
			}
			expect(pace.comparisons.previous).toMatchObject({start: '2026-04-25'});
			expect(await spentInList('2026-04-25', '2026-07-24')).toBe(pace.comparisons.previous!.total);
			expect(await listed(QUARTER)).toMatchObject({spent: '264.60', scope: QUARTER_SCOPE});
		});

		it('charts the scope’s quarter in months, each balance moving by its cash flow', async () => {
			const months = {...QUARTER, interval: 'month'};
			const cashFlow = await get<ScopedBankTransactionCashFlow>(`${LIST}/cash-flow`, months);
			const breakdown = await get<ScopedBankTransactionBreakdown>(`${LIST}/breakdown`, {
				...months,
				by: 'category',
			});
			const trend = await get<ScopedBankBalanceTrend>(`${LIST}/balance-trend`, months);
			const expected = [
				{start: '2026-07-25', end: '2026-08-24', spending: '78.00'},
				{start: '2026-08-25', end: '2026-09-24', spending: '89.60'},
				{start: '2026-09-25', end: AS_OF, spending: '97.00'},
			];

			expect(cashFlow.periods.map(({start, end, spending}) => ({start, end, spending}))).toEqual(expected);
			expect(breakdown.periods.map(({start, end, total}) => ({start, end, spending: total}))).toEqual(expected);
			expect(trend.periods.map(({start, end}) => ({start, end}))).toEqual(
				expected.map(({start, end}) => ({start, end})),
			);
			expect(cashFlow.scope).toMatchObject(QUARTER_SCOPE);
			const cents = (amount: string | null) => Math.round(Number(amount) * 100);
			for (const [index, period] of trend.periods.entries()) {
				if (index === 0) continue;
				const change = cents(period.total) - cents(trend.periods[index - 1].total);
				expect(change).toBe(cents(cashFlow.periods[index].net));
			}
		});

		it('lists the scope’s days, narrowed by the list’s own dates, and names the days it listed', async () => {
			expect(await listed({...QUARTER, filter: {date: {from: '2026-09-01', to: '2026-09-24'}}})).toMatchObject({
				spent: '9.60',
				scope: {from: '2026-09-01', through: '2026-09-24'},
			});
		});

		it('answers the summary, pace and stands out for the scope’s week against the six weeks before it', async () => {
			const week = inScope('week', AS_OF);
			const summary = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, week);
			const pace = await get<ScopedSpendingPace>(`${LIST}/spending-pace`, week);
			const standsOut = await get<ScopedStandsOut>(`${LIST}/stands-out`, week);
			const weeks = ['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05'];

			expect(summary).toMatchObject({
				interval: 'week',
				start: '2026-10-12',
				end: AS_OF,
				daysInMonth: 7,
				totals: {spending: '7.00'},
				baseline: {periods: weeks, spendingByThrough: '16.60'},
				categories: [{category: 'EATING_OUT', spending: '7.00', baselineAverage: '0.00'}],
			});
			expect(pace).toMatchObject({spending: '7.00', usual: {periods: weeks, byLastCoveredDay: '16.60'}});
			expect(pace.comparisons).toMatchObject({
				previous: {start: '2026-10-05', end: '2026-10-11'},
				lastYear: null,
			});
			expect(pace.comparisons.previous!.daily).toHaveLength(7);
			expect(pace.comparisons.previous!.byThrough).toBe(await spentInList('2026-10-05', '2026-10-07'));
			expect(standsOut.items).toMatchObject([
				{kind: 'CATEGORY_ABOVE', category: 'EATING_OUT', spending: '7.00', usual: '0.00', through: AS_OF},
				{kind: 'ONE_OFF', transaction: {date: '2026-10-14'}},
			]);
			expect((await listed(week)).spent).toBe('7.00');
		});

		it('charts the scope’s week in one period, adding up to the list', async () => {
			const week = {...inScope('week', AS_OF), interval: 'week'};
			const cashFlow = await get<ScopedBankTransactionCashFlow>(`${LIST}/cash-flow`, week);
			const breakdown = await get<ScopedBankTransactionBreakdown>(`${LIST}/breakdown`, {...week, by: 'category'});
			const trend = await get<ScopedBankBalanceTrend>(`${LIST}/balance-trend`, week);
			const days = {start: '2026-10-12', end: AS_OF};

			expect(cashFlow.periods).toMatchObject([{...days, spending: '7.00'}]);
			expect(breakdown.periods).toMatchObject([{...days, total: '7.00'}]);
			expect(trend.periods).toMatchObject([days]);
			expect(await spentInList(days.start, days.end)).toBe('7.00');
		});

		it('counts the scope’s year from the month starting in January, adding up to the list', async () => {
			const year = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, inScope('year', AS_OF));

			expect(year).toMatchObject({
				interval: 'year',
				start: '2026-01-25',
				end: '2027-01-24',
				daysInMonth: 365,
				totals: {spending: '501.60'},
				baseline: {periods: []},
			});
			expect((await listed(inScope('year', AS_OF))).spent).toBe('501.60');
		});

		const RANGE = inScope('custom', '2026-09-20', '2026-10-14');
		const BEFORE_RANGE = ['2026-08-26'];

		it('compares a custom range in the summary and pace with the range as long just before it, and names its one-off purchase', async () => {
			const summary = await get<ScopedBankTransactionSummary>(`${LIST}/summary`, RANGE);
			const pace = await get<ScopedSpendingPace>(`${LIST}/spending-pace`, RANGE);
			const standsOut = await get<ScopedStandsOut>(`${LIST}/stands-out`, RANGE);

			expect(summary).toMatchObject({
				interval: 'custom',
				start: '2026-09-20',
				end: '2026-10-14',
				daysInMonth: 25,
				totals: {spending: '106.00'},
				baseline: {months: [], periods: BEFORE_RANGE, spendingByThrough: '0.60'},
			});
			expect(pace).toMatchObject({spending: '106.00', usual: {periods: BEFORE_RANGE, byLastCoveredDay: '0.60'}});
			expect(summary.comparisons).toEqual(pace.comparisons);
			expect(pace.comparisons).toMatchObject({
				previous: {start: '2026-08-26', end: '2026-09-19', byThrough: '0.60', total: '0.60'},
				lastYear: null,
			});
			expect(pace.comparisons.previous!.daily).toHaveLength(25);
			expect(standsOut).toMatchObject({interval: 'custom', start: '2026-09-20', end: '2026-10-14'});
			expect(standsOut.items).toMatchObject([{kind: 'ONE_OFF', transaction: {date: '2026-09-25'}}]);
			expect((await listed(RANGE)).spent).toBe('106.00');
			expect(await spentInList('2026-08-26', '2026-09-19')).toBe('0.60');
		});

		it('cuts the charts to a custom range’s days, each period adding up to the list', async () => {
			const months = {...RANGE, interval: 'month'};
			const cashFlow = await get<ScopedBankTransactionCashFlow>(`${LIST}/cash-flow`, months);
			const breakdown = await get<ScopedBankTransactionBreakdown>(`${LIST}/breakdown`, {
				...months,
				by: 'category',
			});
			const trend = await get<ScopedBankBalanceTrend>(`${LIST}/balance-trend`, months);
			const expected = [
				{start: '2026-09-20', end: '2026-09-24', complete: false, spending: '9.00'},
				{start: '2026-09-25', end: '2026-10-14', complete: false, spending: '97.00'},
			];

			expect(
				cashFlow.periods.map(({start, end, complete, spending}) => ({start, end, complete, spending})),
			).toEqual(expected);
			expect(breakdown.periods.map(({start, end, total}) => ({start, end, total}))).toEqual(
				expected.map(({start, end, spending}) => ({start, end, total: spending})),
			);
			expect(trend.periods.map(({start, end, total}) => ({start, end, total}))).toEqual([
				{start: '2026-09-20', end: '2026-09-24', total: '1097.00'},
				{start: '2026-09-25', end: '2026-10-14', total: '1000.00'},
			]);
			expect(cashFlow.scope).toMatchObject({from: '2026-09-20', through: '2026-10-14'});
			for (const {start, end, spending} of expected) expect(await spentInList(start, end)).toBe(spending);
		});

		it('ranks and totals a merchant over the scope’s days, adding up to the list', async () => {
			const ranking = await get<ScopedMerchantRanking>('/merchants/ranking', QUARTER);
			const history = `/merchants/${ranking.merchants[0].id}/periods`;
			expect(ranking).toMatchObject({...QUARTER_DAYS, spending: '240.00', scope: QUARTER_SCOPE});
			const quarter = await get<ScopedMerchantGroupPeriods>(history, {...QUARTER, interval: 'quarter'});
			const range = await get<ScopedMerchantGroupPeriods>(history, {...RANGE, interval: 'month'});

			expect(quarter.periods).toEqual([
				{
					start: '2026-07-25',
					end: AS_OF,
					complete: false,
					spent: ranking.merchants[0].spending,
					received: '0.00',
					count: 3,
				},
			]);
			expect(quarter.scope).toMatchObject(QUARTER_SCOPE);
			const merchantGroup = ranking.merchants[0].id;
			expect((await listed({...QUARTER, filter: {merchantGroup}})).spent).toBe(ranking.merchants[0].spending);
			expect((await listed({...RANGE, filter: {merchantGroup}})).spent).toBe('90.00');

			const week = inScope('week', '2026-09-25');
			const inWeek = (await get<ScopedMerchantRanking>('/merchants/ranking', week)).merchants.find(
				({id}) => id === merchantGroup,
			);
			const weekHistory = await get<ScopedMerchantGroupPeriods>(history, {...week, interval: 'week'});
			expect(weekHistory.periods).toEqual([
				{start: '2026-09-21', end: '2026-09-27', complete: true, spent: '90.00', received: '0.00', count: 1},
			]);
			expect(inWeek?.spending).toBe('90.00');
			expect((await listed({...week, filter: {merchantGroup}})).spent).toBe('90.00');
			expect(range.periods.map(({start, end, spent}) => ({start, end, spent}))).toEqual([
				{start: '2026-09-20', end: '2026-09-24', spent: '0.00'},
				{start: '2026-09-25', end: '2026-10-14', spent: '90.00'},
			]);
		});

		it.each([
			['the summary’s month', `${LIST}/summary`, {month: '2026-09'}],
			['a compared read’s period', `${LIST}/period-spending`, {interval: 'quarter', period: AS_OF}],
			['a chart’s range', `${LIST}/cash-flow`, {interval: 'month', from: '2026-07-25', to: AS_OF}],
		])('refuses %s beside the scope’s period', async (_case, path, query) => {
			const response = await agent
				.get(path)
				.query({...QUARTER, ...query})
				.expect(400);
			expect(response.body).toMatchObject({
				code: 'invalid_request',
				fields: expect.arrayContaining([
					expect.objectContaining({
						rule: expect.stringMatching(/^The report scope already names the period, so leave out \w+\.$/),
					}),
				]),
			});
		});

		it.each([
			[
				'a period without its kind',
				{interval: 'month', period: AS_OF, 'scope[period]': AS_OF},
				'scope.interval',
				expect.any(String),
			],
			[
				'a custom range without its last day',
				{'scope[interval]': 'custom', 'scope[period]': AS_OF},
				'scope.to',
				CUSTOM_PERIOD_RANGE,
			],
			[
				'a custom range too long',
				inScope('custom', '2016-10-01', AS_OF),
				'scope.to',
				REPORT_CUSTOM_PERIOD_LENGTH,
			],
			[
				'a period after the given day',
				inScope('month', '2026-11-01'),
				'scope.period',
				PERIOD_SPENDING_FUTURE_PERIOD,
			],
		])('refuses a scope with %s', async (_case, query, field, rule) => {
			const response = await agent
				.get(`${LIST}/period-spending`)
				.query({asOf: AS_OF, ...SCOPE, ...query})
				.expect(400);
			expect(response.body).toMatchObject({
				code: 'invalid_request',
				fields: expect.arrayContaining([{field, rule}]),
			});
		});

		it('refuses a chart by an interval too short for the scope period', async () => {
			const refused = await agent
				.get(`${LIST}/balance-trend`)
				.query({...inScope('custom', '2026-01-01', '2026-04-30'), interval: 'day'})
				.expect(400);
			expect(refused.body).toMatchObject({
				code: 'invalid_request',
				fields: [{field: 'interval', rule: rangeTooLong('day')}],
			});
		});
	});

	describe('compared with last year', () => {
		const LAST_YEAR_AS_OF = '2026-10-18';
		const OCTOBER = {interval: 'month', period: '2026-10-01', asOf: LAST_YEAR_AS_OF, ...SCOPE};
		let read: <T>(path: string, query?: object) => Promise<T>;

		beforeAll(async () => {
			const fixtures = new BankingFixtures(app);
			const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(
				{id: owner.bankAccount.id},
				{transactionsFetchedThrough: LAST_YEAR_AS_OF},
			);
			const at = (name: string, category: string) => ({
				category,
				description: name,
				merchantKey: `EXPENSE:${name.toLowerCase()}`,
			});
			const market = at('Example Market', 'GROCERIES');
			const [, , cinema, shop] = await fixtures.createTransactions(owner.bankAccount, [
				bookedRow('2025-09-10', '-5.00', market),
				bookedRow('2025-10-10', '-40.00', market),
				bookedRow('2025-12-05', '-9.00', at('Example Cinema', 'ENTERTAINMENT')),
				bookedRow('2026-09-07', '-12.00', at('Example Shop', 'SHOPPING')),
				...['04', '05', '06', '07', '08', '09'].map((month) => bookedRow(`2026-${month}-05`, '-30.00', market)),
				bookedRow('2026-10-02', '-20.00', market),
				bookedRow('2024-12-20', '-1.00'),
			]);
			for (const [name, transaction] of [
				['Night out', cinema],
				['Home', shop],
			] as const) {
				const {id} = (await owner.agent.post('/tags').send({name}).expect(201)).body as Tag;
				await owner.agent
					.put(`${LIST}/${transaction.id}/tags`)
					.send({tagIds: [id]})
					.expect(200);
			}
			read = async <T>(path: string, query: object = OCTOBER) =>
				(await owner.agent.get(path).query(query).expect(200)).body as T;
		});

		it('lists the categories spent on only in a compared month, leaving out months read but not compared', async () => {
			const spending = await read<ScopedPeriodSpending>(`${LIST}/period-spending`);

			expect(spending.comparisons).toMatchObject({
				usual: {periods: ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01']},
				previous: {periods: ['2026-09-01']},
				lastYear: {periods: ['2025-10-01']},
			});
			expect(spending.unspentCategories).toEqual([
				{category: 'SHOPPING', spending: '0.00', usual: '2.00', previous: '12.00', lastYear: '0.00'},
			]);
		});

		it('lists the merchants paid only in a compared month, leaving out months read but not compared', async () => {
			const ranking = await read<ScopedMerchantRanking>('/merchants/ranking');

			expect(ranking.unspentMerchants).toEqual([
				expect.objectContaining({name: 'Example Shop', usual: '2.00', previous: '12.00', lastYear: '0.00'}),
			]);
		});

		it('compares the scope’s month, quarter and year in the summary and pace with the one before and a year earlier, as period spending does', async () => {
			const october = {
				asOf: LAST_YEAR_AS_OF,
				...SCOPE,
				'scope[interval]': 'month',
				'scope[period]': '2026-10-01',
			};
			const summary = await read<ScopedBankTransactionSummary>(`${LIST}/summary`, october);
			const pace = await read<ScopedSpendingPace>(`${LIST}/spending-pace`, october);
			const spending = await read<ScopedPeriodSpending>(`${LIST}/period-spending`, october);

			expect(summary.comparisons).toEqual(pace.comparisons);
			expect(pace.comparisons).toMatchObject({
				previous: {start: '2026-09-01', end: '2026-09-30', byThrough: '42.00', total: '42.00'},
				lastYear: {start: '2025-10-01', end: '2025-10-31', byThrough: '40.00', total: '40.00'},
			});
			expect(pace.comparisons.previous!.daily.slice(3, 7)).toEqual([
				{day: 4, cumulative: '0.00'},
				{day: 5, cumulative: '30.00'},
				{day: 6, cumulative: '30.00'},
				{day: 7, cumulative: '42.00'},
			]);
			expect(pace.comparisons.lastYear!.daily).toHaveLength(31);
			expect(spending.total).toMatchObject({previous: '42.00', lastYear: '40.00'});

			const quarter = {...october, 'scope[interval]': 'quarter'};
			const quarterPace = await read<ScopedSpendingPace>(`${LIST}/spending-pace`, quarter);
			const quarterSpending = await read<ScopedPeriodSpending>(`${LIST}/period-spending`, quarter);
			expect(quarterPace.comparisons).toMatchObject({
				previous: {start: '2026-07-01', end: '2026-09-30', byThrough: '30.00', total: '102.00'},
				lastYear: {start: '2025-10-01', end: '2025-12-31', byThrough: '40.00', total: '49.00'},
			});
			expect(quarterSpending.total).toMatchObject({previous: '30.00', lastYear: '40.00'});

			const year = {...october, 'scope[interval]': 'year'};
			const yearSummary = await read<ScopedBankTransactionSummary>(`${LIST}/summary`, year);
			const yearSpending = await read<ScopedPeriodSpending>(`${LIST}/period-spending`, year);
			expect(yearSummary.comparisons).toMatchObject({
				previous: {start: '2025-01-01', end: '2025-12-31', byThrough: '45.00', total: '54.00'},
				lastYear: null,
			});
			expect(yearSpending.total).toMatchObject({previous: '45.00'});
		});

		it('lists the tags used only in a compared month, leaving out months read but not compared', async () => {
			const tags = await read<ScopedTagSpending>('/tags/spending');

			expect(tags.unspentTags).toEqual([
				expect.objectContaining({name: 'Home', usual: '2.00', previous: '12.00', lastYear: '0.00'}),
			]);
		});
	});
});
