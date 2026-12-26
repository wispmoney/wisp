import type {
	RecurringChanges,
	ScopedRecurringExpectedPayments,
	ScopedRecurringSeriesLists,
	ScopedRecurringSummary,
	ScopedStandsOut,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {addDays} from '@core/time/days';

import {bankRow} from '../../utils/bank-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {AS_OF, RECURRING, STANDS_OUT, reportReader, scopeTo} from '../../utils/report-utils';

const paid = (name: string, day: string, amounts: string[]) =>
	amounts.map((amount, index) =>
		bankRow(`2026-${String(index + 5).padStart(2, '0')}-${day}`, amount, {
			category: 'SERVICES',
			counterpartyName: name,
		}),
	);
const STREAM = paid('Example Stream', '08', Array<string>(6).fill('-12.00'));
const STREAM_MOVED = {
	first: [
		...STREAM.slice(0, 3),
		...paid('Example Gym', '03', Array<string>(6).fill('-30.00')),
		...paid('Example Club', '16', [...Array<string>(5).fill('-12.00'), '-15.00']),
	],
	second: STREAM.slice(3),
};

const accountThrough = (transactionsFetchedThrough: string) => ({
	transactionsFetchedThrough,
	transactions: [bankRow('2026-01-05', '-1.00')],
});

type RecurringRows = {
	first: TestBankTransactionInput[];
	second?: TestBankTransactionInput[];
	firstThrough?: string;
};

async function createRecurringOwner({first, second = [], firstThrough = AS_OF}: RecurringRows) {
	const {agent, bankData} = await createOwner({
		bankData: [
			{
				accounts: [
					{transactionsFetchedThrough: firstThrough, transactions: first},
					{transactionsFetchedThrough: AS_OF, transactions: second},
					accountThrough('2026-10-14'),
				],
			},
		],
	});
	const [firstId, secondId, lateId] = bankData[0].bankAccounts.map(({id}) => id);
	return {agent, get: reportReader(agent).get, first: firstId, second: secondId, late: lateId};
}

async function addAccountThrough(agent: TestAgent, day: string): Promise<string> {
	return (await storeBankData(agent, {accounts: [accountThrough(day)]})).bankAccounts[0].id;
}

const scopedTo = (...chosen: string[]) => ({asOf: AS_OF, ...scopeTo(...chosen)});

describe('Recurring payments in the report scope', () => {
	it('lists a recurring payment under the account its latest payment came from, counting this month through the last counted day', async () => {
		const {agent, get, first, second, late} = await createRecurringOwner(STREAM_MOVED);
		const lists = (...chosen: string[]) => get<ScopedRecurringSeriesLists>(RECURRING, scopedTo(...chosen));

		const moved = await lists(second);
		expect(moved.expenses.series).toEqual([
			expect.objectContaining({name: 'Example Stream', transactionCount: 6, monthlyEquivalent: '12.00'}),
		]);
		expect(moved.expenses).toMatchObject({monthlyTotal: '12.00', thisMonth: {paid: '12.00'}});
		expect(moved.scope).toMatchObject({bankAccountIds: [second], from: '2026-10-01', through: AS_OF});
		expect((await lists(first)).expenses).toMatchObject({
			series: [{name: 'Example Gym'}, {name: 'Example Club'}],
			thisMonth: {paid: '45.00', remaining: '0.00'},
		});
		expect((await lists(first, second)).expenses.series.map(({name}) => name)).toEqual([
			'Example Gym',
			'Example Club',
			'Example Stream',
		]);

		const behind = await lists(first, late);
		expect(behind.scope).toMatchObject({from: '2026-10-01', through: '2026-10-14'});
		expect(behind.expenses.thisMonth).toEqual({month: '2026-10', paid: '30.00', remaining: '12.00'});
		const club = (lists: ScopedRecurringSeriesLists) =>
			lists.expenses.series.find(({name}) => name === 'Example Club');
		expect(club(await lists(first))).toMatchObject({latestAmount: '15.00', lastDate: '2026-10-16'});
		expect(club(behind)).toMatchObject({
			latestAmount: '12.00',
			monthlyEquivalent: '12.00',
			transactionCount: 5,
			lastDate: '2026-09-16',
			nextExpectedDate: '2026-10-16',
			status: 'ACTIVE',
			flags: [],
			thisMonth: {paid: [], due: [{date: '2026-10-16', amount: '12.00', late: false}]},
		});
		const september = await addAccountThrough(agent, '2026-09-30');
		const uncounted = await lists(first, september);
		expect(uncounted.expenses.thisMonth).toEqual({month: '2026-10', paid: '0.00', remaining: '42.00'});
		expect(uncounted.expenses.series.map(({name, nextExpectedDate}) => [name, nextExpectedDate])).toEqual([
			['Example Gym', '2026-10-03'],
			['Example Club', '2026-10-16'],
		]);
		const midSeptember = await addAccountThrough(agent, '2026-09-15');
		expect(club(await lists(first, midSeptember))).toMatchObject({lastDate: '2026-08-16', transactionCount: 4});
	});

	it('sums the recurring payments of the chosen accounts and lists the next ones, through the last counted day', async () => {
		const {get, first, second, late} = await createRecurringOwner(STREAM_MOVED);

		expect(await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scopedTo(first, late))).toMatchObject({
			expenseMonthlyTotal: '42.00',
			expenseThisMonth: {month: '2026-10', paid: '30.00', remaining: '12.00'},
			upcoming: [
				{name: 'Example Club', nextExpectedDate: '2026-10-16'},
				{name: 'Example Gym', nextExpectedDate: '2026-11-03'},
			],
			scope: {from: '2026-10-01', through: '2026-10-14'},
		});
		expect((await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scopedTo(first))).upcoming).toMatchObject([
			{name: 'Example Gym', nextExpectedDate: '2026-11-03'},
			{name: 'Example Club', nextExpectedDate: '2026-11-16'},
		]);

		expect(await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scopedTo(second))).toMatchObject({
			expenseMonthlyTotal: '12.00',
			upcoming: [{name: 'Example Stream'}],
			scope: {bankAccountIds: [second], from: '2026-10-01', through: AS_OF},
		});
	});

	it('lists the price changes and new recurring payments of the chosen accounts, over the scope’s period', async () => {
		const {agent, get, first, second, late} = await createRecurringOwner({
			first: paid('Example Club', '16', [...Array<string>(5).fill('-12.00'), '-15.00']),
			second: paid('Example Radio', '28', [...Array<string>(4).fill('-6.00'), '-9.00']),
		});
		const names = async (query: object) =>
			(await get<RecurringChanges>(`${RECURRING}/changes`, query)).changes.map(({series}) => series.name);
		const period = (interval: string, day: string, to?: string) => ({
			'scope[interval]': interval,
			'scope[period]': day,
			...(to && {'scope[to]': to}),
		});

		expect(await names({month: '2026-09', asOf: AS_OF})).toEqual(['Example Radio']);
		expect(await names({...scopedTo(first), month: '2026-10'})).toEqual(['Example Club']);
		expect(await names({...scopedTo(second), month: '2026-10'})).toEqual([]);
		expect(await names({...scopedTo(second), month: '2026-09'})).toEqual(['Example Radio']);
		expect(await names({...scopedTo(first, late), month: '2026-10'})).toEqual([]);
		expect(await names({...scopedTo(first, second), ...period('quarter', '2026-08-15')})).toEqual([
			'Example Radio',
		]);
		expect(await names({...scopedTo(), ...period('custom', '2026-09-28', '2026-10-16')})).toEqual([
			'Example Radio',
		]);

		await agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);
		const october = {...scopedTo(first, second), ...period('month', '2026-10-01')};
		expect(await get<RecurringChanges>(`${RECURRING}/changes`, october)).toMatchObject({
			month: '2026-09',
			changes: [
				{kind: 'PRICE_CHANGE', series: {name: 'Example Club'}, priceChange: {since: '2026-10-16'}},
				{kind: 'PRICE_CHANGE', series: {name: 'Example Radio'}, priceChange: {since: '2026-09-28'}},
			],
		});
		expect(await names({...scopedTo(first, second), month: '2026-09'})).toEqual(['Example Club', 'Example Radio']);
		expect(await names({month: '2026-09', asOf: AS_OF})).toEqual(['Example Radio']);

		await agent
			.get(`${RECURRING}/changes`)
			.query({...october, month: '2026-10'})
			.expect(400);
	});

	it('names one of the chosen accounts for a recurring payment that moved after the last counted day', async () => {
		const lessons = Array.from({length: 12}, (_, week) =>
			bankRow(addDays('2026-07-29', week * 7), '-10.00', {
				category: 'SERVICES',
				counterpartyName: 'Example Lessons',
			}),
		);
		const {agent, get, first, second} = await createRecurringOwner({
			first: lessons.slice(0, 7),
			second: lessons.slice(7),
		});
		const behind = await addAccountThrough(agent, '2026-09-15');
		const lastPaidOn = async (...chosen: string[]) => {
			const {expenses} = await get<ScopedRecurringSeriesLists>(RECURRING, scopedTo(...chosen));
			const {upcoming} = await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scopedTo(...chosen));
			const {payments} = await get<ScopedRecurringExpectedPayments>(`${RECURRING}/expected`, {
				...scopedTo(...chosen),
				from: AS_OF,
				to: '2026-10-24',
			});
			const named = [...expenses.series, ...upcoming, ...payments.map(({series}) => series)];
			expect(named).toHaveLength(3);
			return {
				lastDate: expenses.series[0].lastDate,
				bankAccountIds: [...new Set(named.map(({bankAccountId}) => bankAccountId))],
			};
		};

		expect(await lastPaidOn(second)).toEqual({lastDate: '2026-10-14', bankAccountIds: [second]});
		expect(await lastPaidOn(first, second, behind)).toEqual({lastDate: '2026-09-09', bankAccountIds: [first]});
		expect(await lastPaidOn(second, behind)).toEqual({lastDate: '2026-09-09', bankAccountIds: [second]});
	});

	it('expects the payments of the series counted under the chosen accounts, through the last day they all cover', async () => {
		const {get, first, second, late} = await createRecurringOwner(STREAM_MOVED);
		const expected = async (chosen: string[], asOf = AS_OF) => {
			const answer = await get<ScopedRecurringExpectedPayments>(`${RECURRING}/expected`, {
				...scopedTo(...chosen),
				asOf,
				from: asOf,
				to: '2026-12-17',
			});
			return {payments: answer.payments.map(({date, series}) => [date, series.name]), scope: answer.scope};
		};
		expect(await expected([second])).toMatchObject({
			payments: [
				['2026-11-08', 'Example Stream'],
				['2026-12-08', 'Example Stream'],
			],
			scope: {bankAccountIds: [second], from: null, through: AS_OF},
		});
		const lateExpected = {
			payments: [
				['2026-11-03', 'Example Gym'],
				['2026-11-16', 'Example Club'],
				['2026-12-03', 'Example Gym'],
				['2026-12-16', 'Example Club'],
			],
			scope: {
				from: null,
				through: '2026-10-14',
				heldBackBy: [{bankAccountId: late, coveredThrough: '2026-10-14'}],
			},
		};
		expect(await expected([first, late])).toMatchObject(lateExpected);
		expect(await expected([first, late], '2026-11-15')).toMatchObject({
			payments: [
				['2026-11-16', 'Example Club'],
				['2026-12-03', 'Example Gym'],
				['2026-12-16', 'Example Club'],
			],
			scope: lateExpected.scope,
		});
	});

	it('expects the payments of chosen accounts without a covered day through the given day', async () => {
		const {agent, get} = await createRecurringOwner({first: []});
		const stored = await storeBankData(agent, {
			accounts: [{transactions: paid('Example Lessons', '20', Array<string>(6).fill('-25.00'))}],
		});
		const unsynced = stored.bankAccounts[0].id;

		const answer = await get<ScopedRecurringExpectedPayments>(`${RECURRING}/expected`, {
			...scopedTo(unsynced),
			from: AS_OF,
			to: '2026-12-17',
		});
		expect(answer).toMatchObject({
			payments: [
				{date: '2026-10-20', series: {name: 'Example Lessons'}},
				{date: '2026-11-20', series: {name: 'Example Lessons'}},
			],
			expenseTotal: '50.00',
			scope: {bankAccountIds: [unsynced], through: null},
		});
	});

	it('keeps the billing day of a recurring payment that moved accounts, through the last counted day', async () => {
		const power = (date: string) =>
			bankRow(date, '-40.00', {category: 'SERVICES', counterpartyName: 'Example Power'});
		const {get, second, late} = await createRecurringOwner({
			first: ['2026-05-03', '2026-06-03', '2026-07-03'].map(power),
			second: ['2026-08-16', '2026-09-16', '2026-10-16'].map(power),
		});
		const series = async (...chosen: string[]) => {
			const {expenses} = await get<ScopedRecurringSeriesLists>(RECURRING, scopedTo(...chosen));
			return {month: expenses.thisMonth, series: expenses.series.find(({name}) => name === 'Example Power')};
		};

		expect(await series(second)).toMatchObject({
			month: {paid: '40.00', remaining: '0.00'},
			series: {transactionCount: 6, anchorDay: 16, nextExpectedDate: '2026-11-16'},
		});
		expect(await series(second, late)).toMatchObject({
			month: {paid: '0.00', remaining: '40.00'},
			series: {
				transactionCount: 5,
				lastDate: '2026-09-16',
				anchorDay: 16,
				nextExpectedDate: '2026-10-16',
				monthlyEquivalent: '40.00',
				status: 'ACTIVE',
				flags: [],
				thisMonth: {paid: [], due: [{date: '2026-10-16', amount: '40.00', late: false}]},
			},
		});
	});

	it('expects next month’s payment made early after the last counted day', async () => {
		const asOf = '2026-10-31';
		const {get, first, late} = await createRecurringOwner({
			firstThrough: asOf,
			first: [
				...paid('Example Hosting', '02', Array<string>(6).fill('-5.00')),
				bankRow('2026-10-29', '-5.00', {
					category: 'SERVICES',
					counterpartyName: 'Example Hosting',
				}),
			],
		});
		const hosting = async (...chosen: string[]) =>
			(await get<ScopedRecurringSeriesLists>(RECURRING, {...scopedTo(...chosen), asOf})).expenses.series.find(
				({name}) => name === 'Example Hosting',
			);

		expect(await hosting(first)).toMatchObject({
			nextExpectedDate: '2026-12-02',
			nextMonth: {paid: [{date: '2026-10-29', amount: '5.00'}], due: []},
		});
		expect(await hosting(first, late)).toMatchObject({
			nextExpectedDate: '2026-11-02',
			nextMonth: {paid: [], due: [{date: '2026-11-02', amount: '5.00', late: false}]},
		});
	});

	it('names the chosen accounts’ recurring price rises and new recurring payments through the last counted day', async () => {
		const asOf = '2026-10-31';
		const {get, first, late} = await createRecurringOwner({
			firstThrough: asOf,
			first: [
				...paid('Example Stream', '16', [...Array<string>(4).fill('-10.00'), '-11.50', '-13.00']),
				...['2026-10-15', '2026-10-22', '2026-10-29'].map((date) =>
					bankRow(date, '-7.50', {category: 'SERVICES', counterpartyName: 'Example Boxes'}),
				),
			],
		});
		const recurringLines = async (...chosen: string[]) =>
			(await get<ScopedStandsOut>(STANDS_OUT, {...scopedTo(...chosen), asOf})).items.filter(
				(item) => 'series' in item,
			);

		expect(await recurringLines(first)).toMatchObject([
			{kind: 'PRICE_RISE', series: {name: 'Example Stream', latestAmount: '13.00'}, amount: '13.00'},
			{kind: 'NEW_SERIES', series: {name: 'Example Boxes'}},
		]);
		expect(await recurringLines(first, late)).toMatchObject([
			{
				kind: 'PRICE_RISE',
				series: {name: 'Example Stream', latestAmount: '11.50'},
				priceChange: {amount: '1.50', since: '2026-09-16'},
				amount: '11.50',
			},
		]);
	});
});
