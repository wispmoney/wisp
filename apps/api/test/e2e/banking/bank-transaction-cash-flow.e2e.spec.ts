import type {PeriodCoverage} from '@wisp/contracts';

import {bankRow, createOwnerWithoutMainCurrency} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';
import {CASH_FLOW, SUMMARY, cents, createReportOwner, euros} from '../../utils/report-utils';
import {createHousehold, createSeptemberOwner, listedAmount} from '../../utils/summary-household';

describe('Cash flow', () => {
	const period = (
		start: string,
		end: string,
		complete: boolean,
		spending: string,
		income: string,
		covered: PeriodCoverage = complete ? 'whole' : 'part',
		missingBaseAmount = 0,
	) => ({
		start,
		end,
		complete,
		covered,
		spending,
		income,
		net: euros(cents(income) - cents(spending)),
		excluded: {missingBaseAmount},
	});
	const unknown = (start: string, end: string) => ({
		start,
		end,
		complete: false,
		covered: 'none',
		spending: null,
		income: null,
		net: null,
		excluded: {missingBaseAmount: 0},
	});

	it('totals every month asked for, unknown before the data starts, cutting the running month at the given day', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'month', from: '2026-05-20', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);

		expect(body).toMatchObject({
			baseCurrency: 'EUR',
			interval: 'month',
			periods: [
				unknown('2026-05-01', '2026-05-31'),
				unknown('2026-06-01', '2026-06-30'),
				period('2026-07-01', '2026-07-31', true, '120.00', '1000.00', 'whole'),
				period('2026-08-01', '2026-08-31', true, '330.00', '0.00'),
				period('2026-09-01', '2026-09-30', true, '75.00', '0.00'),
				period('2026-10-01', '2026-10-18', false, '79.60', '2000.00', 'part', 1),
			],
			scope: {from: '2026-05-01', through: '2026-10-18'},
		});
	});

	it('says which months the owner’s data covers whole, in part or not at all', async () => {
		const {agent} = await createReportOwner([bankRow('2026-06-10', '-40.00')], {
			syncCoveredFrom: '2026-06-10',
			syncCoveredThrough: '2026-08-20',
			transactionsFetchedThrough: '2026-08-20',
		});

		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'month', from: '2026-01-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);
		expect(body.periods).toEqual([
			unknown('2026-01-01', '2026-01-31'),
			unknown('2026-02-01', '2026-02-28'),
			unknown('2026-03-01', '2026-03-31'),
			unknown('2026-04-01', '2026-04-30'),
			unknown('2026-05-01', '2026-05-31'),
			period('2026-06-01', '2026-06-30', false, '40.00', '0.00', 'part'),
			period('2026-07-01', '2026-07-31', true, '0.00', '0.00', 'whole'),
			period('2026-08-01', '2026-08-20', false, '0.00', '0.00', 'part'),
			unknown('2026-09-01', '2026-09-30'),
			unknown('2026-10-01', '2026-10-18'),
		]);
	});

	it('counts each payment in the month it was made, as the list filtered to that month shows it', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							syncCoveredFrom: '2026-08-01',
							syncCoveredThrough: '2026-09-30',
							transactionsFetchedThrough: '2026-09-30',
							transactions: [
								bankRow('2026-09-02', '-40.00', {transactionDate: '2026-08-31'}),
								bankRow('2026-09-05', '-10.00'),
								{amount: '-5.00', bookingDate: null, transactionDate: '2026-09-06', pending: true},
							],
						},
					],
				},
			],
		});
		const [paidInAugust] = bankData[0].bankAccounts[0].transactionIds;

		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'month', from: '2026-08-01', to: '2026-09-30', asOf: '2026-09-30'})
			.expect(200);
		expect(body.periods).toEqual([
			period('2026-08-01', '2026-08-31', true, '40.00', '0.00'),
			period('2026-09-01', '2026-09-30', false, '15.00', '0.00', 'whole'),
		]);

		const august = await agent
			.get('/bank-transactions')
			.query({'filter[date][from]': '2026-08-01', 'filter[date][to]': '2026-08-31'})
			.expect(200);
		expect(august.body.transactions.map(({id}: {id: string}) => id)).toEqual([paidInAugust]);
	});

	it('matches the monthly summary totals for every month', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'month', from: '2026-07-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);
		for (const row of body.periods) {
			const {body: summary} = await agent
				.get(SUMMARY)
				.query({month: row.start.slice(0, 7), asOf: '2026-10-18'})
				.expect(200);
			expect([row.spending, row.income, row.net]).toEqual([
				summary.totals.spending,
				summary.totals.income,
				summary.totals.net,
			]);
		}
	});

	it('groups weeks from Monday and reconciles each with the filtered list', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'week', from: '2026-09-30', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);

		expect(body.periods).toEqual([
			period('2026-09-28', '2026-10-04', true, '46.60', '0.00'),
			period('2026-10-05', '2026-10-11', true, '48.00', '2000.00'),
			period('2026-10-12', '2026-10-18', false, '0.00', '0.00', 'whole', 1),
		]);
		for (const row of body.periods) {
			expect((await listedAmount(agent, 'SPENDING', row.start, row.end)).amount).toBe(row.spending);
			expect((await listedAmount(agent, 'INCOME', row.start, row.end)).amount).toBe(row.income);
		}
	});

	it('totals whole years and leaves out another owner’s rows', async () => {
		await createHousehold();
		const {agent} = await createSeptemberOwner();
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'year', from: '2024-03-01', to: '2026-12-02', asOf: '2026-12-02'})
			.expect(200);

		expect(body).toMatchObject({
			baseCurrency: 'EUR',
			interval: 'year',
			periods: [
				unknown('2024-01-01', '2024-12-31'),
				unknown('2025-01-01', '2025-12-31'),
				period('2026-01-01', '2026-10-18', false, '1039.00', '25.00'),
			],
		});
	});

	it('names no currency and counts the unconverted rows of an owner without a main currency', async () => {
		const {agent} = await createOwnerWithoutMainCurrency({
			transactionsFetchedThrough: '2026-10-18',
			transactions: [bankRow('2026-10-02', '-9.00')],
		});
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'year', from: '2026-01-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);

		expect(body).toMatchObject({
			baseCurrency: null,
			periods: [{start: '2026-01-01', spending: '0.00', income: '0.00', excluded: {missingBaseAmount: 1}}],
		});
	});

	it('counts an uncategorized credit as income, as the monthly summary does', async () => {
		const {agent} = await createSeptemberOwner();
		const [{body: flow}, {body: summary}] = await Promise.all([
			agent
				.get(CASH_FLOW)
				.query({interval: 'month', from: '2026-09-01', to: '2026-09-30', asOf: '2026-10-18'})
				.expect(200),
			agent.get(SUMMARY).query({month: '2026-09', asOf: '2026-10-18'}).expect(200),
		]);

		expect(flow.periods).toEqual([period('2026-09-01', '2026-09-30', true, '40.00', '25.00')]);
		expect([flow.periods[0].spending, flow.periods[0].income]).toEqual([
			summary.totals.spending,
			summary.totals.income,
		]);
	});

	it('marks a first week that starts before the history as partial', async () => {
		const {agent} = await createHousehold();
		const {body} = await agent
			.get(CASH_FLOW)
			.query({interval: 'week', from: '2026-07-01', to: '2026-07-12', asOf: '2026-10-18'})
			.expect(200);

		expect(body.periods).toEqual([
			period('2026-06-29', '2026-07-05', false, '20.00', '0.00'),
			period('2026-07-06', '2026-07-12', true, '0.00', '1000.00'),
		]);
	});

	it.each([
		['104 weeks', {interval: 'week', from: '2024-10-21', to: '2026-10-18', asOf: '2026-10-18'}],
		['240 months', {interval: 'month', from: '2006-11-01', to: '2026-10-18', asOf: '2026-10-18'}],
		['20 years', {interval: 'year', from: '2007-01-01', to: '2026-10-18', asOf: '2026-10-18'}],
	])('accepts exactly %s', async (_case, query) => {
		const {agent} = await createOwner();
		await agent.get(CASH_FLOW).query(query).expect(200);
	});

	it.each([
		[
			'a range that runs backwards',
			{interval: 'month', from: '2026-10-02', to: '2026-10-01', asOf: '2026-10-01'},
			'to',
			"The end date can't be before the start date.",
		],
		[
			'more than 104 weeks',
			{interval: 'week', from: '2024-10-01', to: '2026-10-18', asOf: '2026-10-18'},
			'from',
			'A report by week can cover at most 104 weeks, counting partial ones.',
		],
		[
			'more than 240 months',
			{interval: 'month', from: '2006-10-01', to: '2026-10-18', asOf: '2026-10-18'},
			'from',
			'A report by month can cover at most 240 months, counting partial ones.',
		],
		[
			'more than 20 years',
			{interval: 'year', from: '2006-12-31', to: '2026-10-18', asOf: '2026-10-18'},
			'from',
			'A report by year can cover at most 20 years, counting partial ones.',
		],
		[
			'an end after the given date',
			{interval: 'month', from: '2026-10-01', to: '2026-10-19', asOf: '2026-10-18'},
			'to',
			"The end date can't be after the given date.",
		],
	])('explains why it rejects %s', async (_case, query, field, rule) => {
		const {agent} = await createOwner();
		const {body} = await agent.get(CASH_FLOW).query(query).expect(400);
		expect(body).toMatchObject({
			code: 'invalid_request',
			fields: [{field, rule}],
		});
	});

	it.each([
		['an unknown interval', {interval: 'day', from: '2026-10-01', to: '2026-10-18', asOf: '2026-10-18'}],
		['a month where a day belongs', {interval: 'month', from: '2026-01', to: '2026-10-18', asOf: '2026-10-18'}],
		['a missing end', {interval: 'month', from: '2026-01-01'}],
		['a missing date', {interval: 'month', from: '2026-01-01', to: '2026-10-18'}],
		['an impossible day', {interval: 'month', from: '2026-01-01', to: '2026-02-30', asOf: '2026-02-30'}],
	])('rejects %s', async (_case, query) => {
		const {agent} = await createOwner();
		await agent.get(CASH_FLOW).query(query).expect(400);
	});
});
