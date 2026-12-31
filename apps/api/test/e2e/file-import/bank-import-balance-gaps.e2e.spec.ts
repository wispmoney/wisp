import type {BankImportSummary} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {
	CamtStatement,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	Stated,
	THIRD_EXAMPLE_IBAN,
	THREE_MONTHS,
	camt053,
	statementOf,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {BankDays, linkBank} from '../../utils/account-join';
import {
	type Expected,
	type Source,
	addSources,
	balancesInEveryOrder,
	bank,
	daysOf,
	file,
	statement,
	trendOf,
} from '../../utils/balance-orders';
import {importTables, ownerRows, removeImport} from '../../utils/bank-import-data';
import {createOwnerReportingIn} from '../../utils/bank-rows';
import {haveRates} from '../../utils/fx-rates';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {everyWayToSplit} from '../../utils/upload-orders';

enableFileImportE2e();

const fileOf = (stated: Stated, account?: Partial<CamtStatement>) =>
	Buffer.from(camt053([statementOf(stated, account)]));

const BEFORE: Stated = {
	opens: ['2024-12-01', '1000.00'],
	closes: ['2024-12-31', '900.00'],
	rows: [['2024-12-15', '-100.00']],
};
const MISSING: Stated = {
	opens: ['2025-01-01', '900.00'],
	closes: ['2025-02-28', '2400.00'],
	rows: [['2025-02-10', '1500.00']],
};
const AFTER: Stated = {
	opens: ['2025-03-01', '2400.00'],
	closes: ['2025-10-31', '2500.00'],
	rows: [
		['2025-03-10', '50.00'],
		['2025-10-31', '50.00'],
	],
};
const [BEFORE_FILE, MISSING_FILE, AFTER_FILE] = [BEFORE, MISSING, AFTER].map((stated) => fileOf(stated));

const MONTHS = {interval: 'month', from: '2024-12-01', to: '2025-10-31'};
const AROUND_THE_GAP = ['2024-12-31', '2025-01-31', '2025-02-28', '2025-03-31', '2025-09-30', '2025-10-31'];
const WITH_THE_GAP = ['900.00', null, null, '2450.00', '2450.00', '2500.00'];
const WITHOUT_A_GAP = ['900.00', '900.00', '2400.00', '2450.00', '2450.00', '2500.00'];

describe('Balances around a gap between statements', () => {
	jest.setTimeout(120_000);

	async function totalsOn(agent: TestAgent, days: string[], range = MONTHS) {
		const periods = await trendOf(agent, range);
		return days.map((day) => periods.find(({end}) => end === day)?.total);
	}

	async function importEach(agent: TestAgent, files: Buffer[]) {
		const imports: BankImportSummary[] = [];
		for (const file of files) imports.push((await importFile(agent, file)).body);
		return imports;
	}

	it('shows no balance on the days between two statements, for any range asked', async () => {
		const {agent} = await createOwner();
		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
		const december = daysOf('2024-12-01', '2024-12-31');
		expect(await totalsOn(agent, ['2024-12-31', '2024-12-15'], december)).toEqual(['900.00', '900.00']);
		expect(await totalsOn(agent, ['2024-12-31'], {...MONTHS, to: '2024-12-31'})).toEqual(['900.00']);
		const between = await trendOf(agent, daysOf('2024-12-31', '2025-03-15'));
		expect(between.filter(({total}) => total === null).map(({end}) => end)).toEqual(
			between.map(({end}) => end).filter((end) => end > '2024-12-31' && end < '2025-03-01'),
		);
		expect(between[1]).toMatchObject({
			total: null,
			unknownBalances: 1,
			accounts: [{balance: null, ownBalance: null, unknown: true}],
		});
	});

	const FEBRUARY = statement(['2025-02-01', '1200.00'], ['2025-02-28', '2400.00'], [['2025-02-05', '1200.00']]);
	const DECEMBER_AT_MIDDAY = file(BEFORE);
	const EVENING = file({rows: [['2024-12-31', '-20.00']]});
	const DECEMBER_COMPLETE = statement(
		['2024-11-01', '1010.00'],
		['2024-12-31', '880.00'],
		[
			['2024-11-05', '-10.00'],
			['2024-12-15', '-100.00'],
			['2024-12-31', '-20.00'],
		],
	);
	const JANUARY = statement(['2025-01-01', '880.00'], ['2025-01-31', '930.00'], [['2025-01-10', '50.00']]);
	const MAY_WITHOUT_BALANCES = file({
		rows: [
			['2025-05-10', '-20.00'],
			['2025-05-20', '-30.00'],
		],
	});
	const NOVEMBER_WITHOUT_BALANCES = file({rows: [['2025-11-15', '-10.00']]});
	const threeMonths = ({withoutOpening}: {withoutOpening: 0 | 1}) =>
		THREE_MONTHS.map((month, index) => file(index === withoutOpening ? {...month, opens: undefined} : month));
	const linkedBank = (balance: string, from: string) =>
		bank({balance, covers: [from, '2025-10-31'], rows: [['2025-10-31', '50.00']]});

	it.each<{name: string; sources: Source[]; entered?: string; today: string; expected: Expected}>([
		{
			name: 'a missing statement',
			sources: [file(BEFORE), file(AFTER)],
			today: '2500.00',
			expected: {
				'2024-12-15': '900.00',
				'2024-12-31': '900.00',
				'2025-01-01': null,
				'2025-02-28': null,
				'2025-03-01': '2400.00',
				'2025-03-10': '2450.00',
				'2025-10-31': '2500.00',
			},
		},
		{
			name: 'every statement',
			sources: [file(BEFORE), file(MISSING), file(AFTER)],
			today: '2500.00',
			expected: {
				'2024-12-31': '900.00',
				'2025-01-31': '900.00',
				'2025-02-10': '2400.00',
				'2025-03-09': '2400.00',
				'2025-10-31': '2500.00',
			},
		},
		{
			name: 'a gap of which a statement fills the later part',
			sources: [file(BEFORE), FEBRUARY, file(AFTER)],
			today: '2500.00',
			expected: {
				'2024-12-31': '900.00',
				'2025-01-01': null,
				'2025-01-31': null,
				'2025-02-01': '1200.00',
				'2025-02-05': '2400.00',
				'2025-02-28': '2400.00',
				'2025-03-01': '2400.00',
			},
		},
		{
			name: 'two gaps',
			sources: [
				file(BEFORE),
				statement(['2025-03-01', '2400.00'], ['2025-04-30', '2450.00'], [['2025-03-10', '50.00']]),
				statement(['2025-07-01', '3000.00'], ['2025-08-31', '3010.00'], [['2025-07-05', '10.00']]),
			],
			today: '3010.00',
			expected: {
				'2024-12-31': '900.00',
				'2025-02-28': null,
				'2025-03-01': '2400.00',
				'2025-04-30': '2450.00',
				'2025-05-01': null,
				'2025-06-30': null,
				'2025-07-01': '3000.00',
				'2025-07-05': '3010.00',
			},
		},
		{
			name: 'a gap without a day between its statements',
			sources: [
				file(BEFORE),
				statement(['2025-01-01', '1000.00'], ['2025-01-31', '1005.00'], [['2025-01-01', '5.00']]),
			],
			today: '1005.00',
			expected: {'2024-12-31': '900.00', '2025-01-01': '1005.00'},
		},
		{
			name: 'a gap after which the opening balance has the day of the closing balance before',
			sources: [
				file(BEFORE),
				statement(['2024-12-31', '1000.00'], ['2025-01-31', '1005.00'], [['2025-01-10', '5.00']]),
			],
			today: '1005.00',
			expected: {'2024-12-31': '900.00', '2025-01-01': '1000.00', '2025-01-10': '1005.00'},
		},
		{
			name: 'two statements of one day between which a payment is missing',
			sources: [
				file(BEFORE),
				statement(['2024-12-31', '1000.00'], ['2025-01-31', '1005.00'], [['2024-12-31', '5.00']]),
			],
			today: '1005.00',
			expected: {'2024-12-15': '1000.00', '2024-12-30': '1000.00', '2024-12-31': '1005.00'},
		},
		{
			name: 'unseen payments that cancel out',
			sources: [
				file(BEFORE),
				statement(['2025-03-01', '900.00'], ['2025-04-30', '950.00'], [['2025-03-10', '50.00']]),
			],
			today: '950.00',
			expected: {'2024-12-31': '900.00', '2025-02-10': '900.00', '2025-03-10': '950.00'},
		},
		{
			name: 'only overlapping statements',
			sources: [
				file(BEFORE),
				statement(
					['2024-12-15', '1000.00'],
					['2025-01-31', '950.00'],
					[
						['2024-12-15', '-100.00'],
						['2025-01-10', '50.00'],
					],
				),
			],
			today: '950.00',
			expected: {'2024-12-15': '900.00', '2025-01-09': '900.00', '2025-01-10': '950.00'},
		},
		{
			name: 'a statement read during its last day, and one that overlaps it',
			sources: [
				DECEMBER_AT_MIDDAY,
				statement(
					['2024-12-15', '1000.00'],
					['2025-01-31', '930.00'],
					[
						['2024-12-15', '-100.00'],
						['2024-12-31', '-20.00'],
						['2025-01-10', '50.00'],
					],
				),
			],
			today: '930.00',
			expected: {'2024-12-20': '900.00', '2024-12-31': '880.00', '2025-01-05': '880.00', '2025-01-10': '930.00'},
		},
		{
			name: 'a statement read during its last day, the complete one and the next month',
			sources: [DECEMBER_AT_MIDDAY, DECEMBER_COMPLETE, JANUARY],
			today: '930.00',
			expected: {
				'2024-11-05': '1000.00',
				'2024-12-10': '1000.00',
				'2024-12-30': '900.00',
				'2024-12-31': '880.00',
				'2025-01-05': '880.00',
				'2025-01-10': '930.00',
			},
		},
		{
			name: 'a statement read during its last day and the complete one, both before a gap',
			sources: [DECEMBER_AT_MIDDAY, DECEMBER_COMPLETE, file(AFTER)],
			today: '2500.00',
			expected: {'2024-12-30': '900.00', '2024-12-31': '880.00', '2025-01-01': null, '2025-03-01': '2400.00'},
		},
		{
			name: 'a file without balances for the month before the first statement',
			sources: [
				MAY_WITHOUT_BALANCES,
				statement(['2025-06-01', '450.00'], ['2025-06-30', '400.00'], [['2025-06-10', '-50.00']]),
			],
			today: '400.00',
			expected: {'2025-05-15': '480.00', '2025-05-31': '450.00', '2025-06-05': '450.00', '2025-06-10': '400.00'},
		},
		{
			name: 'only a file without balances and a balance entered later',
			sources: [MAY_WITHOUT_BALANCES],
			entered: '450.00',
			today: '450.00',
			expected: {'2025-05-10': '480.00', '2025-05-19': '480.00', '2025-05-20': '450.00'},
		},
		{
			name: 'a balance entered after the last statement',
			sources: [file(BEFORE), file(AFTER), NOVEMBER_WITHOUT_BALANCES],
			entered: '5000.00',
			today: '5000.00',
			expected: {
				'2024-12-31': '900.00',
				'2025-01-31': null,
				'2025-03-31': '2450.00',
				'2025-10-31': '2500.00',
				'2025-11-01': '5010.00',
				'2025-11-15': '5000.00',
			},
		},
		{
			name: 'a linked bank without a gap',
			sources: [
				bank({
					balance: '500.00',
					covers: ['2025-09-01', '2025-10-31'],
					rows: [
						['2025-09-10', '-20.00'],
						['2025-10-20', '-30.00'],
					],
				}),
			],
			today: '500.00',
			expected: {'2025-09-10': '530.00', '2025-10-19': '530.00', '2025-10-20': '500.00', '2025-10-31': '500.00'},
		},
		{
			name: 'a linked bank that covers the whole gap',
			sources: [
				file(BEFORE),
				file(AFTER),
				bank({
					balance: '2500.00',
					covers: ['2024-12-10', '2025-10-31'],
					rows: [
						['2024-12-15', '-100.00'],
						['2025-02-10', '1500.00'],
						['2025-03-10', '50.00'],
						['2025-10-31', '50.00'],
					],
				}),
			],
			today: '2500.00',
			expected: {
				'2024-12-15': '900.00',
				'2025-01-20': '900.00',
				'2025-02-15': '2400.00',
				'2025-03-10': '2450.00',
				'2025-10-31': '2500.00',
			},
		},
		{
			name: 'a linked bank whose first covered day books a weekend payment, and a statement of the time before',
			sources: [
				bank({
					balance: '500.00',
					covers: ['2025-03-03', '2025-10-31'],
					rows: [
						['2025-03-03', '-20.00', '2025-03-01'],
						['2025-10-20', '-30.00'],
					],
				}),
				statement(
					['2025-01-01', '600.00'],
					['2025-10-31', '500.00'],
					[
						['2025-01-10', '-40.00'],
						['2025-02-10', '-10.00'],
						['2025-03-03', '-20.00'],
						['2025-10-20', '-30.00'],
					],
				),
			],
			today: '500.00',
			expected: {'2025-01-15': '560.00', '2025-02-28': '550.00', '2025-03-03': '530.00', '2025-10-31': '500.00'},
		},
		{
			name: 'a break in a linked bank that a statement fills',
			sources: [
				bank({
					balance: '500.00',
					covers: ['2025-09-01', '2025-10-31'],
					rows: [
						['2025-02-10', '-10.00'],
						['2025-03-10', '-20.00'],
						['2025-10-20', '-30.00'],
					],
				}),
				statement(
					['2025-02-01', '600.00'],
					['2025-10-31', '500.00'],
					[
						['2025-02-10', '-10.00'],
						['2025-03-10', '-20.00'],
						['2025-06-10', '-40.00'],
						['2025-10-20', '-30.00'],
					],
				),
			],
			today: '500.00',
			expected: {
				'2025-02-20': '590.00',
				'2025-03-31': '570.00',
				'2025-06-20': '530.00',
				'2025-08-31': '530.00',
				'2025-10-31': '500.00',
			},
		},
		{
			name: 'a linked bank that starts where the last statement ends',
			sources: [file(BEFORE), file(AFTER), linkedBank('2500.00', '2025-06-01')],
			today: '2500.00',
			expected: {'2024-12-31': '900.00', '2025-01-31': null, '2025-03-10': '2450.00', '2025-10-31': '2500.00'},
		},
		{
			name: 'a linked bank that starts after the last statement and agrees with it',
			sources: [
				statement(['2025-03-01', '2400.00'], ['2025-05-31', '2450.00'], [['2025-03-10', '50.00']]),
				linkedBank('2500.00', '2025-09-01'),
			],
			today: '2500.00',
			expected: {'2025-03-10': '2450.00', '2025-08-31': '2450.00', '2025-10-31': '2500.00'},
		},
		{
			name: 'a linked bank that starts after the last statement and counts an overdraft in its balance',
			sources: [
				statement(['2025-03-01', '2400.00'], ['2025-05-31', '2450.00'], [['2025-03-10', '50.00']]),
				linkedBank('3000.00', '2025-09-01'),
			],
			today: '3000.00',
			expected: {
				'2025-03-10': '2450.00',
				'2025-05-31': '2450.00',
				'2025-06-01': null,
				'2025-08-31': null,
				'2025-09-01': '2950.00',
				'2025-10-31': '3000.00',
			},
		},
		{
			name: 'a statement read during its last day, a payment of that evening from another file, and the next month',
			sources: [DECEMBER_AT_MIDDAY, EVENING, JANUARY],
			today: '930.00',
			expected: {'2024-12-20': '900.00', '2024-12-31': '880.00', '2025-01-05': '880.00', '2025-01-10': '930.00'},
		},
		{
			name: 'a statement read during its last day, a payment of that evening from another file, and a balance entered later',
			sources: [DECEMBER_AT_MIDDAY, EVENING],
			entered: '880.00',
			today: '880.00',
			expected: {'2024-12-15': '900.00', '2024-12-30': '900.00', '2024-12-31': '880.00'},
		},
		...['2025-01-10', '2024-12-31'].map((day) => ({
			name: `opening balances dated the closing day before, a first payment on ${day}, and 50 missing without a day between`,
			sources: [
				statement(['2024-12-01', '1000.00'], ['2024-12-31', '900.00'], [['2024-12-31', '-100.00']]),
				statement(['2024-12-31', '900.00'], ['2025-01-31', '950.00'], [[day, '50.00']]),
				statement(['2025-01-31', '1000.00'], ['2025-02-28', '1010.00'], [['2025-02-10', '10.00']]),
			],
			today: '1010.00',
			expected: {
				'2024-12-31': day === '2024-12-31' ? '950.00' : '900.00',
				'2025-01-31': '950.00',
				'2025-02-01': '1000.00',
				'2025-02-10': '1010.00',
			},
		})),
		{
			name: 'a statement without an opening balance, one that follows on, and 50 missing before the third',
			sources: threeMonths({withoutOpening: 0}),
			today: '1060.00',
			expected: {
				'2025-01-25': '900.00',
				'2025-02-05': '900.00',
				'2025-02-28': '1000.00',
				'2025-03-01': '1050.00',
			},
		},
		{
			name: 'a statement without an opening balance between two with one, and 50 missing before the last',
			sources: threeMonths({withoutOpening: 1}),
			today: '1060.00',
			expected: {
				'2025-01-25': '900.00',
				'2025-02-05': null,
				'2025-02-28': '1050.00',
				'2025-03-01': '1050.00',
			},
		},
		{
			name: 'a statement without an opening balance, one that follows on, and a balance entered later',
			sources: threeMonths({withoutOpening: 0}).slice(0, 2),
			entered: '1200.00',
			today: '1200.00',
			expected: {'2025-01-25': '900.00', '2025-02-05': '900.00', '2025-02-10': '1000.00'},
		},
		{
			name: 'a statement, one without an opening balance that follows it, and a balance entered later',
			sources: threeMonths({withoutOpening: 1}).slice(0, 2),
			entered: '1200.00',
			today: '1200.00',
			expected: {'2025-01-25': '900.00', '2025-02-05': null, '2025-02-10': '1200.00'},
		},
	])(
		'has the same balances, today’s too, in whatever order and uploads they come, for $name',
		async ({sources, entered, today, expected}) => {
			const found = await balancesInEveryOrder(sources, Object.keys(expected), entered);
			expect(found).toEqual(found.map(({order}) => ({order, today: Number(today), balances: expected})));
		},
	);

	it('knows every day once the missing statement is imported, and has the gap back when that import is removed', async () => {
		const {agent} = await createOwner();
		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);

		const missing = await importFile(agent, MISSING_FILE);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITHOUT_A_GAP);
		const days = await trendOf(agent, daysOf('2024-12-31', '2025-03-15'));
		expect(days.filter(({total}) => total === null)).toEqual([]);

		await removeImport(agent, missing.body.id);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
	});

	it('has no balance before a gap whose earlier closing balance an older import did not store, until the missing statement or the files themselves are imported', async () => {
		const {agent} = await createOwner();
		const {body: imported} = await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);
		// apps/api/docs/file-import.md, "Balances": imports from before the closing balances around a gap were stored hold the newest one only, without its statement's start.
		await importTables().imports.update(imported.id, {
			closingBalances: [{bankAccountId: imported.accounts[0].id, date: '2025-10-31', amount: '2500.00'}],
		});

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual([null, null, null, '2450.00', '2450.00', '2500.00']);
		expect(await totalsOn(agent, ['2024-12-31'], daysOf('2024-12-01', '2024-12-31'))).toEqual([null]);

		const missing = await importFile(agent, MISSING_FILE);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITHOUT_A_GAP);

		await removeImport(agent, missing.body.id);
		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
	});

	it('has no balance before a gap in an older import into a linked account, which stored no closing balance', async () => {
		const {agent} = await createOwner();
		const bankDays: BankDays = {balance: '2500.00', covers: ['2025-06-01', '2025-10-31'], rows: []};
		await linkBank(agent, EXAMPLE_IBAN, bankDays);
		const {body: imported} = await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);
		await importTables().imports.update(imported.id, {closingBalances: []});

		expect((await totalsOn(agent, AROUND_THE_GAP)).slice(0, 4)).toEqual([null, null, null, '2450.00']);
	});

	it('finds the gap between two older imports that stored only their closing balances', async () => {
		const {agent} = await createOwner();
		const imports = await importEach(agent, [BEFORE_FILE, AFTER_FILE]);
		const tables = importTables();
		for (const {id} of imports) {
			const {closingBalances} = await tables.imports.findOneByOrFail({id});
			await tables.imports.update(id, {
				closingBalances: closingBalances.map(({bankAccountId, date, amount}) => ({
					bankAccountId,
					date,
					amount,
				})),
			});
		}

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
	});

	it('has no total while one shown account has a gap, keeps the other accounts’ own amounts, and leaves a hidden account’s gap to that account', async () => {
		await haveRates('SEK', {'2024-11-29': '10'});
		const {agent} = await createOwnerReportingIn('EUR', []);
		const steady: Stated = {
			opens: ['2024-12-01', '1010.00'],
			closes: ['2025-10-31', '1000.00'],
			rows: [['2024-12-02', '-10.00']],
		};
		const inKronor = {iban: THIRD_EXAMPLE_IBAN, currency: 'SEK'};
		const {body} = await importFiles(agent, [
			BEFORE_FILE,
			AFTER_FILE,
			fileOf(steady, {iban: OTHER_EXAMPLE_IBAN}),
			fileOf(BEFORE, inKronor),
			fileOf(AFTER, inKronor),
		]).expect(201);
		const accounts = await importTables().bankAccounts.find({
			where: (body as BankImportSummary).accounts.map(({id}) => ({id})),
			relations: {bankConnection: true},
		});
		const byIban = (iban: string) => accounts.find((account) => account.iban === iban)!;
		const [gapped, other, kronor] = [EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, THIRD_EXAMPLE_IBAN].map(byIban);

		const read = async () => {
			const periods = await trendOf(agent, MONTHS);
			return ['2024-12-31', '2025-01-31', '2025-03-31'].map((day) => {
				const {total, unknownBalances, accounts: rows} = periods.find(({end}) => end === day)!;
				const of = (id: string) => rows.find((row) => row.id === id)!;
				return {
					total,
					unknownBalances,
					own: [gapped, other, kronor].map(({id}) => of(id).ownBalance),
					unknown: [gapped, other, kronor].map(({id}) => of(id).unknown),
					kronorInEuro: of(kronor.id).balance,
				};
			});
		};
		const known = {unknownBalances: 0, unknown: [false, false, false]};
		const own = (amount: string | null) => [amount, '1000.00', amount];
		expect(await read()).toEqual([
			{...known, total: '1990.00', own: own('900.00'), kronorInEuro: '90.00'},
			{
				total: null,
				unknownBalances: 2,
				own: own(null),
				unknown: [true, false, true],
				kronorInEuro: null,
			},
			{...known, total: '3695.00', own: own('2450.00'), kronorInEuro: '245.00'},
		]);

		await agent
			.patch(`/bank-connections/${kronor.bankConnection.id}/accounts/${kronor.id}`)
			.send({isHidden: true})
			.expect(200);

		expect(await read()).toEqual([
			{...known, total: '1900.00', own: own('900.00'), kronorInEuro: '90.00'},
			{total: null, unknownBalances: 1, own: own(null), unknown: [true, false, false], kronorInEuro: null},
			{...known, total: '3450.00', own: own('2450.00'), kronorInEuro: '245.00'},
		]);
	});

	it('counts back over every day, in one upload or two, when a payment is gone from statements that follow on', async () => {
		const next: Stated = {
			opens: ['2025-01-01', '900.00'],
			closes: ['2025-01-31', '950.00'],
			rows: [
				['2025-01-10', '80.00'],
				['2025-01-31', '-30.00'],
			],
		};
		for (const uploads of everyWayToSplit([file(BEFORE), file(next)], () => true)) {
			const {id: ownerId, agent} = await createOwner();
			await addSources(agent, [{iban: EXAMPLE_IBAN, uploads}]);
			const payment = (await ownerRows(ownerId)).find(({bookingDate}) => bookingDate === '2025-01-10')!;

			await importTables().transactions.delete(payment.id);

			const everyDay = await trendOf(agent, daysOf('2024-12-15', '2025-01-31'));
			expect(everyDay.map(({total}) => total)).toEqual([...everyDay.slice(1).map(() => '980.00'), '950.00']);
		}
	});
});
