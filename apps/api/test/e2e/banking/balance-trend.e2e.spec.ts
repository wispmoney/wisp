import type {BankBalanceTrend, ScopedBankBalanceTrend} from '@wisp/contracts';

import {bankRow, createOwnerReportingIn, createOwnerWithoutMainCurrency} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {haveRates} from '../../utils/fx-rates';
import {createOwner, storeBankData} from '../../utils/owner';
import {BALANCE_TREND as TREND} from '../../utils/report-utils';
import {removeDates, undatedRow} from '../../utils/summary-household';

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can date an account's creation.
async function addedAt(bankAccountId: string, createdAt: string): Promise<void> {
	await bankingRepositories().accountRows.update(bankAccountId, {createdAt: new Date(createdAt)});
}

async function createEuroKronaOwner() {
	await haveRates('SEK', {'2019-02-28': '10', '2019-03-29': '11'});
	const {agent, bankData} = await createOwnerReportingIn('EUR', [
		{
			accounts: [
				{
					balance: '1000.00',
					transactionsFetchedThrough: '2019-03-31',
					transactions: [
						undatedRow('-50.00'),
						bankRow('2019-01-10', '500.00'),
						bankRow('2019-02-05', '-200.00'),
						bankRow('2019-03-20', '300.00'),
					],
				},
				{currency: 'SEK', balance: '10000.00', transactions: [bankRow('2019-02-15', '1000.00')]},
				{isActive: false, balance: '5.00', transactions: [bankRow('2018-06-01', '5.00')]},
			],
		},
		{status: 'CANCELLED', accounts: [{balance: '7.00', transactions: [bankRow('2018-06-01', '7.00')]}]},
	]);
	const [euro, krona] = bankData[0].bankAccounts;
	await removeDates(euro.transactionIds[0]);
	return {agent, euroAccountId: euro.id, kronaAccountId: krona.id};
}

describe('Balance trend', () => {
	it('rebuilds each month-end balance from today’s balances in each account’s currency, and converts it at that month’s rate', async () => {
		const {agent, euroAccountId, kronaAccountId} = await createEuroKronaOwner();
		const {body} = await agent
			.get(TREND)
			.query({interval: 'month', from: '2018-12-01', to: '2019-03-31', asOf: '2026-10-18'})
			.expect(200);
		const balances = (euro: string | null, krona: string | null, ownKrona: string | null) =>
			[
				{id: euroAccountId, balance: euro, ownBalance: euro, unknown: false},
				{id: kronaAccountId, balance: krona, ownBalance: ownKrona, unknown: ownKrona === null},
			].sort((a, b) => a.id.localeCompare(b.id));

		expect(body.baseCurrency).toBe('EUR');
		expect(body.interval).toBe('month');
		expect(
			body.periods.map((period: {accounts: {id: string}[]}) => ({
				...period,
				accounts: [...period.accounts].sort((a, b) => a.id.localeCompare(b.id)),
			})),
		).toEqual([
			{
				start: '2019-01-01',
				end: '2019-01-31',
				complete: true,
				total: '900.00',
				unknownBalances: 1,
				accounts: balances('900.00', null, null),
			},
			{
				start: '2019-02-01',
				end: '2019-02-28',
				complete: true,
				total: '1700.00',
				unknownBalances: 0,
				accounts: balances('700.00', '1000.00', '10000.00'),
			},
			{
				start: '2019-03-01',
				end: '2019-03-31',
				complete: true,
				total: '1909.09',
				unknownBalances: 0,
				accounts: balances('1000.00', '909.09', '10000.00'),
			},
		]);
	});

	it('counts the shown accounts that held money before their history starts, until it does', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							balance: '1000.00',
							transactionsFetchedThrough: '2019-03-31',
							transactions: [bankRow('2019-01-10', '-10.00')],
						},
						{
							balance: '300.00',
							transactions: [bankRow('2019-02-05', '500.00'), bankRow('2019-03-05', '-200.00')],
						},
						{balance: '5000.00', transactions: [bankRow('2019-03-10', '-20.00')]},
						{balance: '7000.00', hidden: true, transactions: [bankRow('2019-03-10', '-20.00')]},
					],
				},
			],
		});

		const [, , late] = bankData[0].bankAccounts;
		const {body} = await agent
			.get(TREND)
			.query({interval: 'month', from: '2018-12-01', to: '2019-03-31', asOf: '2026-10-18'})
			.expect(200);
		expect(
			(body as BankBalanceTrend).periods.map(({end, total, unknownBalances, accounts}) => ({
				end,
				total,
				unknownBalances,
				unknown: accounts.filter(({unknown}) => unknown).map(({id}) => id),
			})),
		).toEqual([
			{end: '2019-01-31', total: '1000.00', unknownBalances: 1, unknown: [late.id]},
			{end: '2019-02-28', total: '1500.00', unknownBalances: 1, unknown: [late.id]},
			{end: '2019-03-31', total: '6300.00', unknownBalances: 0, unknown: []},
		]);
	});

	it('names an account without payments with the day its balance starts, also when its bank fetch covers earlier days', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							balance: '100.00',
							transactionsFetchedThrough: '2019-03-31',
							transactions: [bankRow('2019-01-10', '-10.00')],
						},
						{balance: '900.00', syncCoveredFrom: '2019-03-21', syncCoveredThrough: '2019-03-31'},
					],
				},
			],
		});
		const [, savings] = bankData[0].bankAccounts;
		await addedAt(savings.id, '2019-03-28T10:00:00.000Z');
		const trendOf = async (to: string) => {
			const {body} = await agent
				.get(TREND)
				.query({interval: 'day', from: '2019-03-20', to, asOf: '2019-03-31'})
				.expect(200);
			return body as ScopedBankBalanceTrend;
		};

		const {periods, scope} = await trendOf('2019-03-31');
		expect(periods.map(({end, total}) => [end, total]).slice(7, 9)).toEqual([
			['2019-03-27', '100.00'],
			['2019-03-28', '1000.00'],
		]);
		const started = [{bankAccountId: savings.id, coveredFrom: '2019-03-28'}];
		expect(scope).toMatchObject({newAccounts: started, laterAccounts: []});
		expect((await trendOf('2019-03-25')).scope).toMatchObject({newAccounts: [], laterAccounts: started});
	});

	it('ends a running week at the given day, at the rate published by then', async () => {
		const {agent} = await createEuroKronaOwner();
		const {body} = await agent
			.get(TREND)
			.query({interval: 'week', from: '2019-03-18', to: '2019-03-20', asOf: '2019-03-20'})
			.expect(200);
		expect(body.periods).toEqual([
			expect.objectContaining({start: '2019-03-18', end: '2019-03-20', complete: false, total: '2000.00'}),
		]);
	});

	it('rebuilds each day-end balance across a month end the way it rebuilds month ends', async () => {
		const {agent} = await createEuroKronaOwner();
		const {body} = await agent
			.get(TREND)
			.query({interval: 'day', from: '2019-01-30', to: '2019-02-06', asOf: '2026-10-18'})
			.expect(200);
		expect(body.interval).toBe('day');
		expect(
			body.periods.map(({start, end, complete, total}: Record<string, unknown>) => ({
				start,
				end,
				complete,
				total,
			})),
		).toEqual([
			...['01-30', '01-31', '02-01', '02-02', '02-03', '02-04'].map((day) => ({
				start: `2019-${day}`,
				end: `2019-${day}`,
				complete: true,
				total: '900.00',
			})),
			{start: '2019-02-05', end: '2019-02-05', complete: true, total: '700.00'},
			{start: '2019-02-06', end: '2019-02-06', complete: true, total: '700.00'},
		]);
	});

	it('rebuilds day ends from the bank-reported balance, counting what it already holds however late it is booked', async () => {
		const {agent} = await createOwner({
			bankData: [
				{
					syncedAt: '2020-03-08T18:00:00Z',
					accounts: [
						{
							balance: '500.00',
							transactionsFetchedThrough: '2020-03-09',
							transactions: [
								bankRow('2020-03-02', '-30.00'),
								bankRow('2020-03-09', '-100.00', {transactionDate: '2020-03-07'}),
								bankRow('2020-03-07', '-20.00', {transactionDate: '2020-03-09'}),
								bankRow('2020-03-09', '-40.00', {transactionDate: '2020-03-09'}),
								bankRow('2020-03-09', '-80.00', {transactionDate: '2020-03-07', pending: true}),
							],
						},
					],
				},
			],
		});

		const {body} = await agent
			.get(TREND)
			.query({interval: 'day', from: '2020-03-06', to: '2020-03-09', asOf: '2026-10-18'})
			.expect(200);
		expect(
			(body as BankBalanceTrend).periods.map(({end, accounts}) => ({
				end,
				balance: accounts[0].balance,
			})),
		).toEqual([
			{end: '2020-03-06', balance: '620.00'},
			{end: '2020-03-07', balance: '600.00'},
			{end: '2020-03-08', balance: '500.00'},
			{end: '2020-03-09', balance: '500.00'},
		]);
	});

	it('takes the reported and added days in the owner time zone, and an imported balance on its stored day', async () => {
		const {agent} = await createOwner();
		await agent.patch('/accounts/me').send({timeZone: 'America/New_York'}).expect(200);
		const {bankAccounts: reported} = await storeBankData(agent, {
			syncedAt: '2020-03-02T04:30:00Z',
			accounts: [
				{
					balance: '500.00',
					transactionsFetchedThrough: '2020-03-02',
					transactions: [
						bankRow('2020-02-25', '-30.00'),
						bankRow('2020-03-02', '-40.00', {transactionDate: '2020-03-02'}),
					],
				},
				{balance: '100.00'},
			],
		});
		const [reportedLate, addedLate] = reported;
		await addedAt(addedLate.id, '2020-02-29T04:30:00Z');
		const {bankAccounts: files} = await storeBankData(agent, {
			statementFiles: true,
			accounts: [
				{
					balance: '300.00',
					transactionsFetchedThrough: '2020-03-01',
					transactions: [bankRow('2020-02-20', '-10.00'), bankRow('2020-03-01', '-50.00')],
				},
			],
		});
		const [imported] = files;

		const {body} = await agent
			.get(TREND)
			.query({interval: 'day', from: '2020-02-28', to: '2020-03-02', asOf: '2026-10-18'})
			.expect(200);
		const balances = (id: string) =>
			(body as BankBalanceTrend).periods.map(({accounts: rows}) => rows.find((row) => row.id === id)?.balance);
		expect(balances(reportedLate.id)).toEqual(['500.00', '500.00', '500.00', '500.00']);
		expect(balances(addedLate.id)).toEqual(['100.00', '100.00', '100.00', '100.00']);
		expect(balances(imported.id)).toEqual(['350.00', '350.00', '300.00', '300.00']);
	});

	it('accepts exactly 92 days', async () => {
		const {agent} = await createOwner();
		await agent
			.get(TREND)
			.query({interval: 'day', from: '2019-01-01', to: '2019-04-02', asOf: '2026-10-18'})
			.expect(200);
	});

	it('has no total or converted balance where an account with history has no exchange rate yet, only its own', async () => {
		const {agent, kronaAccountId} = await createEuroKronaOwner();
		const {body} = await agent
			.get(TREND)
			.query({interval: 'week', from: '2019-02-18', to: '2019-02-24', asOf: '2026-10-18'})
			.expect(200);
		expect(body.periods).toEqual([expect.objectContaining({end: '2019-02-24', total: null})]);
		expect((body as BankBalanceTrend).periods[0].accounts).toContainEqual({
			id: kronaAccountId,
			balance: null,
			ownBalance: '10000.00',
			unknown: false,
		});
	});

	it('has no total for an owner without a main currency, only each account’s own balance', async () => {
		const {agent, bankData} = await createOwnerWithoutMainCurrency({
			balance: '40.00',
			transactionsFetchedThrough: '2019-12-31',
			transactions: [bankRow('2019-05-01', '-1.00')],
		});

		const {body} = await agent
			.get(TREND)
			.query({interval: 'year', from: '2019-01-01', to: '2019-12-31', asOf: '2026-10-18'})
			.expect(200);

		expect(body).toMatchObject({baseCurrency: null, periods: [{total: null}]});
		expect((body as BankBalanceTrend).periods[0].accounts).toContainEqual({
			id: bankData[0].bankAccounts[0].id,
			balance: null,
			ownBalance: '40.00',
			unknown: false,
		});
	});

	it('leaves another owner’s accounts out', async () => {
		await createEuroKronaOwner();
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							balance: '40.00',
							transactionsFetchedThrough: '2019-12-31',
							transactions: [bankRow('2019-05-01', '-1.00')],
						},
					],
				},
			],
		});

		const {body} = await agent
			.get(TREND)
			.query({interval: 'year', from: '2019-01-01', to: '2019-12-31', asOf: '2026-10-18'})
			.expect(200);

		expect(body.periods).toEqual([
			expect.objectContaining({
				total: '40.00',
				accounts: [{id: bankData[0].bankAccounts[0].id, balance: '40.00', ownBalance: '40.00', unknown: false}],
			}),
		]);
	});

	it.each([
		[
			'a backwards range',
			{interval: 'month', from: '2019-03-01', to: '2019-01-31', asOf: '2026-10-18'},
			'to',
			"The end date can't be before the start date.",
		],
		[
			'a range past the given day',
			{interval: 'month', from: '2019-01-01', to: '2019-03-31', asOf: '2019-03-30'},
			'to',
			"The end date can't be after the given date.",
		],
		[
			'more than 20 years',
			{interval: 'year', from: '1999-01-01', to: '2019-12-31', asOf: '2026-10-18'},
			'from',
			'A report by year can cover at most 20 years, counting partial ones.',
		],
		[
			'more than 92 days',
			{interval: 'day', from: '2019-01-01', to: '2019-04-03', asOf: '2026-10-18'},
			'from',
			'A report by day can cover at most 92 days, counting partial ones.',
		],
	])('rejects %s', async (_, query, field, rule) => {
		const {agent} = await createOwner();
		const response = await agent.get(TREND).query(query).expect(400);
		expect(response.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field, rule}],
		});
	});
});
