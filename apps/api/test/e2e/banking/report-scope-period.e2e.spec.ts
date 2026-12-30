import {
	CUSTOM_PERIOD_RANGE,
	REPORT_CUSTOM_PERIOD_LENGTH,
	type ScopedBankBalanceTrend,
	type ScopedBankTransactionBreakdown,
	type ScopedBankTransactionCashFlow,
	type ScopedBankTransactionSummary,
	type ScopedMerchantGroupPeriods,
	type ScopedMerchantGroupsResponse,
	type ScopedMerchantRanking,
	type ScopedPeriodSpending,
	type ScopedSpendingPace,
	type ScopedStandsOut,
} from '@wisp/contracts';

import {
	AS_OF,
	LIST,
	MERCHANTS,
	type ReportReader,
	COMMON_COVERED_DAY as SCOPE,
	cents,
	createOwnerWithMonthsFromThe25th,
} from '../../utils/report-utils';

describe('Reports with the period in the scope', () => {
	let agent: ReportReader['agent'];
	let get: ReportReader['get'];
	let listed: ReportReader['listed'];
	let spentInList: ReportReader['spentInList'];

	beforeEach(async () => {
		({agent, get, listed, spentInList} = await createOwnerWithMonthsFromThe25th());
	});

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
		for (const [index, period] of trend.periods.entries()) {
			if (index === 0) continue;
			const change = cents(period.total!) - cents(trend.periods[index - 1].total!);
			expect(change).toBe(cents(cashFlow.periods[index].net!));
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
			{
				kind: 'CATEGORY_ABOVE',
				category: 'EATING_OUT',
				spending: '7.00',
				usual: '0.00',
				through: AS_OF,
				isNew: true,
			},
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

		expect(cashFlow.periods.map(({start, end, complete, spending}) => ({start, end, complete, spending}))).toEqual(
			expected,
		);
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
		const list = await get<ScopedMerchantGroupsResponse>(MERCHANTS, QUARTER);
		expect(list.merchants.find(({id}) => id === merchantGroup)?.spent).toBe(ranking.merchants[0].spending);
		expect(list.scope).toMatchObject(QUARTER_SCOPE);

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
		['a custom range too long', inScope('custom', '2016-10-01', AS_OF), 'scope.to', REPORT_CUSTOM_PERIOD_LENGTH],
		[
			'a period after the given day',
			inScope('month', '2026-11-01'),
			'scope.period',
			"The period can't start after the given date.",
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
			fields: [{field: 'interval', rule: 'A report by day can cover at most 92 days, counting partial ones.'}],
		});
	});
});
