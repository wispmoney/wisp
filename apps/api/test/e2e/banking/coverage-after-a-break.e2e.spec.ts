import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankImportSummary, ScopedBankTransactionSummary, ScopedRecurringSeriesLists} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';
import type {Repository} from 'typeorm';

import {addDays} from '@core/time/days';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {
	type CamtStatement,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	camt053,
	ofx,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {type Sync, connectedBank} from '../../utils/bank-syncs';
import {importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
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

	const SYNCED_IN_FEBRUARY: CamtStatement['entries'] = [
		{amount: '30.00', indicator: 'DBIT', bookingDate: '2020-02-10', info: 'Example Shop'},
	];
	const fileWith = (statements: CamtStatement[]) =>
		Buffer.from(camt053(statements.map((statement, index) => ({sequence: String(index + 1), ...statement}))));
	const halfOfTheBreak: CamtStatement = {
		opening: '500.00',
		openingDate: '2020-03-01',
		entries: paidOn('2020-05-05'),
		closing: '493.00',
		closingDate: '2020-06-01',
	};
	const lastMonth: CamtStatement = {
		opening: '400.00',
		openingDate: '2020-08-01',
		entries: paidOn('2020-08-20'),
		closing: '393.00',
		closingDate: '2020-09-08',
	};

	it.each<{name: string; uploads: CamtStatement[][][]; missing: Array<[from: string, to: string]>}>([
		{
			name: 'a statement for the whole break',
			uploads: [[[{...halfOfTheBreak, closingDate: '2020-09-08'}]]],
			missing: [],
		},
		{
			name: 'a file without balances, with quiet days between its payments',
			uploads: [[[{entries: paidOn('2020-03-20', '2020-05-05', '2020-08-20')}]]],
			missing: [
				['2020-03-02', '2020-03-19'],
				['2020-08-21', '2020-09-05'],
			],
		},
		{
			name: 'a statement for the first half',
			uploads: [[[halfOfTheBreak]]],
			missing: [['2020-06-02', '2020-09-05']],
		},
		{
			name: 'a file of two accounts whose first payment here was synced already',
			uploads: [
				[
					[
						{entries: [...SYNCED_IN_FEBRUARY, ...paidOn('2020-08-20')]},
						{iban: OTHER_EXAMPLE_IBAN, entries: paidOn('2020-04-04')},
					],
				],
			],
			missing: [['2020-08-21', '2020-09-05']],
		},
		{
			name: 'two files without balances in one upload, with months between them',
			uploads: [
				[[{entries: paidOn('2020-03-02', '2020-03-31')}], [{entries: paidOn('2020-08-01', '2020-09-05')}]],
			],
			missing: [['2020-04-01', '2020-07-31']],
		},
		{
			name: 'one file with two statements that leave days out',
			uploads: [[[halfOfTheBreak, lastMonth]]],
			missing: [['2020-06-02', '2020-07-31']],
		},
		{
			name: 'two statements that leave days out, and later a file without balances for those days',
			uploads: [[[halfOfTheBreak], [lastMonth]], [[{entries: paidOn('2020-06-02', '2020-07-31')}]]],
			missing: [],
		},
	])('names only the days still missing after importing $name', async ({uploads, missing}) => {
		const {agent, bankAccountId, sync} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of [MARCH, SEPTEMBER]) await sync(each);

		for (const files of uploads) await importFiles(agent, files.map(fileWith)).expect(201);

		const {scope} = await periodOf(agent, 'year', '2020-01-01');
		expect(scope.missingDays.filter((days) => days.bankAccountId === bankAccountId)).toEqual(
			missing.map(([from, to]) => ({bankAccountId, from, to})),
		);
	});

	it.each([
		{
			name: 'to its last payment when it states no period',
			through: undefined,
			balanceOn: '2020-09-10',
			firstMissing: '2020-04-01',
		},
		{
			name: 'to the end of its period when the balance is from later',
			through: '2020-05-31',
			balanceOn: '2020-09-10',
			firstMissing: '2020-06-01',
		},
		{
			name: 'to its balance when the period ends later',
			through: '2020-12-31',
			balanceOn: '2020-06-30',
			firstMissing: '2020-07-01',
		},
	])('counts an OFX file $name', async ({through, balanceOn, firstMissing}) => {
		const {agent, bankAccountId, sync} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of [MARCH, SEPTEMBER]) await sync(each);
		const file = ofx(EXAMPLE_IBAN, {payments: ['2020-03-02', '2020-03-31'], through, balanceOn});

		await importFiles(agent, [file]).expect(201);

		const {scope} = await periodOf(agent, 'year', '2020-01-01');
		expect(scope.missingDays).toEqual([{bankAccountId, from: firstMissing, to: '2020-09-05'}]);
	});

	it('names no day missing on an imported account once a later import brings the days between two statements', async () => {
		const {agent} = await createOwner();
		await importFiles(agent, [[halfOfTheBreak], [lastMonth]].map(fileWith)).expect(201);
		const missing = async () =>
			(await periodOf(agent, 'year', '2020-01-01')).scope.missingDays.map(({from, to}) => [from, to]);
		expect(await missing()).toEqual([['2020-06-02', '2020-07-31']]);

		await importFiles(agent, [fileWith([{entries: paidOn('2020-06-02', '2020-07-31')}])]).expect(201);

		expect(await missing()).toEqual([]);
	});

	it.each([
		{
			name: 'one account',
			file: fileWith([{entries: [...SYNCED_IN_FEBRUARY, ...paidOn('2020-05-05', '2020-08-20')]}]),
			missing: [['2020-08-21', '2020-09-05']],
		},
		{
			name: 'an OFX file with a later balance',
			file: ofx(EXAMPLE_IBAN, {payments: ['2020-03-02', '2020-08-20'], balanceOn: '2020-09-10'}),
			missing: [['2020-08-21', '2020-09-05']],
		},
		{
			name: 'two accounts, from the first payment it added',
			file: fileWith([
				{entries: [...SYNCED_IN_FEBRUARY, ...paidOn('2020-05-05', '2020-08-20')]},
				{iban: OTHER_EXAMPLE_IBAN, entries: paidOn('2020-04-04')},
			]),
			missing: [
				['2020-03-02', '2020-05-04'],
				['2020-08-21', '2020-09-05'],
			],
		},
	])('counts an older import without the days of its files as one file, for $name', async ({file, missing}) => {
		const {agent, bankAccountId, sync} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of [MARCH, SEPTEMBER]) await sync(each);
		const {body} = await importFiles(agent, [file]).expect(201);
		const imports: Repository<BankImport> = getApp().get(getRepositoryToken(BankImport));
		const {accountLastDays} = await imports.findOneByOrFail({id: (body as BankImportSummary).id});

		await imports.update((body as BankImportSummary).id, {
			accountLastDays: accountLastDays.map(({bankAccountId: id, date}) => ({bankAccountId: id, date})),
		});

		const {scope} = await periodOf(agent, 'year', '2020-01-01');
		expect(
			scope.missingDays.filter((days) => days.bankAccountId === bankAccountId).map(({from, to}) => [from, to]),
		).toEqual(missing);
	});

	it('names no day missing when a bank without balances was synced every day before its first complete sync', async () => {
		const {agent, sync} = await connectedBank();
		const days = Array.from({length: 10}, (_, index) => addDays('2020-03-01', index));
		for (const on of days) await sync({on, payments: [[on, '-5.00']], brings: 'an unreadable payment too'});
		await sync({on: '2020-03-11', payments: [['2020-03-11', '-5.00']]});

		const {scope} = await periodOf(agent, 'year', '2020-01-01');

		expect(scope.missingDays).toEqual([]);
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
