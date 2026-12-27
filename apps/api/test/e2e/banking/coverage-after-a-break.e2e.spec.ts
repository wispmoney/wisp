import type {ScopedBankTransactionSummary, ScopedRecurringSeriesLists} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {type CamtStatement, EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {type Sync, connectedBank} from '../../utils/bank-syncs';
import {importFile} from '../../utils/import-utils';
import {RECURRING, SUMMARY, scopeTo} from '../../utils/report-utils';

enableFileImportE2e();

describe('Covered days around a break in a bank connection', () => {
	const MARCH = {
		on: '2020-03-01',
		payments: [
			['2020-01-02', '-5.00'],
			['2020-02-10', '-30.00'],
		],
		available: '500.00',
	} satisfies Sync;
	const SEPTEMBER = {on: '2020-09-10', payments: [['2020-09-05', '20.00']], available: '520.00'} satisfies Sync;

	async function periodOf(agent: TestAgent, interval: 'month' | 'year', period: string) {
		const {body} = await agent
			.get(SUMMARY)
			.query({asOf: '2020-09-12', ...scopeTo(), 'scope[interval]': interval, 'scope[period]': period})
			.expect(200);
		return body as ScopedBankTransactionSummary;
	}

	it.each<{name: string; syncs: Sync[]; missing: [from: string, to: string] | null}>([
		{
			name: 'the first new payment is from the day before the first covered day',
			syncs: [MARCH, SEPTEMBER],
			missing: ['2020-03-02', '2020-09-05'],
		},
		{
			name: 'the new connection brought no payment',
			syncs: [MARCH, {...SEPTEMBER, payments: []}],
			missing: ['2020-03-02', '2020-09-09'],
		},
		{
			name: 'weeks without a payment were synced before it',
			syncs: [MARCH, {on: '2020-04-20', available: '500.00'}, SEPTEMBER],
			missing: ['2020-04-21', '2020-09-05'],
		},
		{
			name: 'another account of the bank kept syncing',
			syncs: [MARCH, {on: '2020-09-05', brings: 'only another account'}, SEPTEMBER],
			missing: ['2020-03-02', '2020-09-05'],
		},
		{
			name: 'another account of the bank failed in the last sync before',
			syncs: [{...MARCH, brings: 'all but another account'}, SEPTEMBER],
			missing: ['2020-03-02', '2020-09-05'],
		},
		{
			name: 'no sync before it brought a balance',
			syncs: [{...MARCH, available: undefined}, SEPTEMBER],
			missing: ['2020-02-11', '2020-09-05'],
		},
		{
			name: 'there was none, and weeks passed without a payment',
			syncs: [MARCH, {on: '2020-05-01', available: '500.00'}, {on: '2020-07-20', available: '500.00'}, SEPTEMBER],
			missing: null,
		},
		{
			name: 'there was none, and the first sync dropped an unreadable payment',
			syncs: [
				{...MARCH, on: '2020-08-20', brings: 'an unreadable payment too'},
				{on: '2020-08-21', available: '500.00'},
				SEPTEMBER,
			],
			missing: null,
		},
	])('names the missing days and compares no month in them, when $name', async ({syncs, missing}) => {
		const {agent, bankAccountId, sync} = await connectedBank();
		for (const each of syncs) await sync(each);

		const {scope} = await periodOf(agent, 'year', '2020-01-01');
		const august = await periodOf(agent, 'month', '2020-08-01');

		expect(scope.missingDays).toEqual(missing ? [{bankAccountId, from: missing[0], to: missing[1]}] : []);
		expect(august.comparisons.previous === null).toBe(missing !== null);
	});

	const paidOn = (...days: string[]): CamtStatement['entries'] =>
		days.map((bookingDate) => ({
			amount: '7.00',
			indicator: 'DBIT',
			bookingDate,
			info: 'Example Shop',
			reference: bookingDate,
		}));

	it.each<{name: string; statement: CamtStatement; missing: Array<[from: string, to: string]>}>([
		{
			name: 'a statement for the whole break',
			statement: {
				opening: '500.00',
				openingDate: '2020-03-01',
				entries: paidOn('2020-05-05'),
				closing: '493.00',
				closingDate: '2020-09-08',
			},
			missing: [],
		},
		{
			name: 'a file without balances, with quiet days between its payments',
			statement: {entries: paidOn('2020-03-20', '2020-05-05', '2020-08-20')},
			missing: [
				['2020-03-02', '2020-03-19'],
				['2020-08-21', '2020-09-05'],
			],
		},
		{
			name: 'a statement for the first half',
			statement: {
				opening: '500.00',
				openingDate: '2020-03-01',
				entries: paidOn('2020-05-05'),
				closing: '493.00',
				closingDate: '2020-06-01',
			},
			missing: [['2020-06-02', '2020-09-05']],
		},
	])('names only the days still missing after importing $name', async ({statement, missing}) => {
		const {agent, bankAccountId, sync} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of [MARCH, SEPTEMBER]) await sync(each);

		await importFile(agent, Buffer.from(camt053([statement])));

		const {scope} = await periodOf(agent, 'year', '2020-01-01');
		expect(scope.missingDays).toEqual(missing.map(([from, to]) => ({bankAccountId, from, to})));
	});

	it('expects a bill due in the missing days on its next date after them, and ends it from that date', async () => {
		const {agent, sync} = await connectedBank();
		const gym = ['2019-11-12', '2019-12-12', '2020-01-12', '2020-02-12'].map(
			(day): [string, string, string, string] => [day, '-20.00', day, 'Example Gym'],
		);
		await sync({...MARCH, payments: gym});
		await sync(SEPTEMBER);
		const billsOn = async (asOf: string) => {
			const {body} = await agent.get(RECURRING).query({asOf}).expect(200);
			return (body as ScopedRecurringSeriesLists).expenses;
		};

		expect(await billsOn('2020-09-11')).toMatchObject({
			series: [{status: 'ACTIVE', flags: [], priceChange: null, nextExpectedDate: '2020-09-12'}],
			thisMonth: {paid: '0.00', remaining: '20.00'},
		});

		await sync({on: '2020-09-14', payments: SEPTEMBER.payments, available: '520.00'});
		expect((await billsOn('2020-09-14')).series).toMatchObject([{status: 'ACTIVE', flags: ['LATE']}]);

		await sync({on: '2020-09-18', payments: SEPTEMBER.payments, available: '520.00'});
		expect(await billsOn('2020-09-18')).toMatchObject({
			series: [{status: 'ENDED', flags: []}],
			thisMonth: {paid: '0.00', remaining: '0.00'},
		});
	});
});
