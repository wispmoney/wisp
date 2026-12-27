import type {BankBalanceTrend, BankImportSummary} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {
	CamtStatement,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	THIRD_EXAMPLE_IBAN,
	camt053,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {fileConnection, importTables, removeImport, setBalance} from '../../utils/bank-import-data';
import {createOwnerReportingIn} from '../../utils/bank-rows';
import {haveRates} from '../../utils/fx-rates';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {BALANCE_TREND} from '../../utils/report-utils';

enableFileImportE2e();

type Stated = {
	opens: [day: string, amount: string];
	closes: [day: string, amount: string];
	rows: Array<[day: string, amount: string]>;
};

const statementOf = ({opens, closes, rows}: Stated, account: Partial<CamtStatement> = {}): CamtStatement => ({
	openingDate: opens[0],
	opening: opens[1],
	closingDate: closes[0],
	closing: closes[1],
	entries: rows.toReversed().map(([bookingDate, amount]) => ({
		bookingDate,
		amount: amount.replace('-', ''),
		indicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
		reference: `${account.iban ?? EXAMPLE_IBAN}-${bookingDate}`,
		info: 'Example Shop',
	})),
	...account,
});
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

describe('Balances around a gap between statements', () => {
	jest.setTimeout(120_000);

	async function trendOf(agent: TestAgent, range: {interval: string; from: string; to: string}) {
		const {body} = await agent
			.get(BALANCE_TREND)
			.query({...range, asOf: '2026-10-18'})
			.expect(200);
		return (body as BankBalanceTrend).periods;
	}

	async function totalsOn(agent: TestAgent, days: string[], range = MONTHS) {
		const periods = await trendOf(agent, range);
		return days.map((day) => periods.find(({end}) => end === day)?.total);
	}

	const daysOf = (from: string, to: string) => ({interval: 'day', from, to});

	async function importEach(agent: TestAgent, files: Buffer[]) {
		const imports: BankImportSummary[] = [];
		for (const file of files) imports.push((await importFile(agent, file)).body);
		return imports;
	}

	it.each([
		{how: 'in one upload', uploads: [[BEFORE_FILE, AFTER_FILE]], blankThrough: '2025-02-28'},
		{how: 'in two uploads', uploads: [[BEFORE_FILE], [AFTER_FILE]], blankThrough: '2025-03-09'},
		{how: 'in two uploads, the later first', uploads: [[AFTER_FILE], [BEFORE_FILE]], blankThrough: '2025-03-09'},
	])(
		'shows each statement’s own balance and none on the days between, imported $how, for any range asked',
		async ({uploads, blankThrough}) => {
			const {agent} = await createOwner();
			for (const files of uploads) await importFiles(agent, files).expect(201);

			expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
			const december = daysOf('2024-12-01', '2024-12-31');
			expect(await totalsOn(agent, ['2024-12-31', '2024-12-15'], december)).toEqual(['900.00', '900.00']);
			expect(await totalsOn(agent, ['2024-12-31'], {...MONTHS, to: '2024-12-31'})).toEqual(['900.00']);
			const between = await trendOf(agent, daysOf('2024-12-31', '2025-03-15'));
			expect(between.filter(({total}) => total === null).map(({end}) => end)).toEqual(
				between.map(({end}) => end).filter((end) => end > '2024-12-31' && end <= blankThrough),
			);
			expect(between[1]).toMatchObject({
				total: null,
				unknownBalances: 1,
				accounts: [{balance: null, ownBalance: null, unknown: true}],
			});
		},
	);

	it('knows every day once the missing statement is imported, and has the gap back when that import is removed', async () => {
		const {agent} = await createOwner();
		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);

		const missing = await importFile(agent, MISSING_FILE);

		const complete = ['900.00', '900.00', '2400.00', '2450.00', '2450.00', '2500.00'];
		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(complete);
		const days = await trendOf(agent, daysOf('2024-12-31', '2025-03-15'));
		expect(days.filter(({total}) => total === null)).toEqual([]);

		await removeImport(agent, missing.body.id);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
	});

	it.each<{name: string; statements: Stated[]; expected: Record<string, string | null>}>([
		{
			name: 'two gaps',
			statements: [
				BEFORE,
				{
					opens: ['2025-03-01', '2400.00'],
					closes: ['2025-04-30', '2450.00'],
					rows: [['2025-03-10', '50.00']],
				},
				{opens: ['2025-07-01', '3000.00'], closes: ['2025-08-31', '3010.00'], rows: [['2025-07-05', '10.00']]},
			],
			expected: {
				'2024-12-31': '900.00',
				'2025-02-28': null,
				'2025-03-31': '2450.00',
				'2025-04-30': '2450.00',
				'2025-05-31': null,
				'2025-06-30': null,
				'2025-07-05': '3010.00',
			},
		},
		{
			name: 'a gap without a day between its statements',
			statements: [
				BEFORE,
				{opens: ['2025-01-01', '1000.00'], closes: ['2025-01-31', '1005.00'], rows: [['2025-01-01', '5.00']]},
			],
			expected: {'2024-12-31': '900.00', '2025-01-01': '1005.00'},
		},
		{
			name: 'unseen payments that cancel out',
			statements: [
				BEFORE,
				{opens: ['2025-03-01', '900.00'], closes: ['2025-04-30', '950.00'], rows: [['2025-03-10', '50.00']]},
			],
			expected: {'2024-12-31': '900.00', '2025-02-10': '900.00', '2025-03-10': '950.00'},
		},
	])('counts back from the nearest statement with $name', async ({statements, expected}) => {
		const files = statements.map((stated) => fileOf(stated));
		for (const uploads of [[files], files.map((file) => [file])]) {
			const {agent} = await createOwner();
			for (const upload of uploads) await importFiles(agent, upload).expect(201);

			const found: Record<string, string | null | undefined> = {};
			for (const day of Object.keys(expected)) [found[day]] = await totalsOn(agent, [day], daysOf(day, day));

			expect(found).toEqual(expected);
		}
	});

	it('has no balance before a gap whose earlier closing balance an older import did not store, until the files are imported again', async () => {
		const {agent} = await createOwner();
		const {body: imported} = await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);
		// apps/api/docs/file-import.md, "Balances": imports from before the closing balances around a gap were stored hold the newest one only, without its statement's start.
		await importTables().imports.update(imported.id, {
			closingBalances: [{bankAccountId: imported.accounts[0].id, date: '2025-10-31', amount: '2500.00'}],
		});

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual([null, null, null, '2450.00', '2450.00', '2500.00']);
		expect(await totalsOn(agent, ['2024-12-31'], daysOf('2024-12-01', '2024-12-31'))).toEqual([null]);

		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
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

	it('counts back from a balance entered after the last statement for the days after that statement only', async () => {
		const {id: ownerId, agent} = await createOwner();
		await importFiles(agent, [BEFORE_FILE, AFTER_FILE]).expect(201);
		const withoutBalances = camt053([
			{entries: [{amount: '10.00', indicator: 'DBIT', bookingDate: '2025-11-15', info: 'Example Cafe'}]},
		]);
		const {body} = await importFile(agent, Buffer.from(withoutBalances));
		const connection = (await fileConnection(ownerId))!;

		await setBalance(agent, connection.id, body.accounts[0].id, '5000.00').expect(200);

		expect(await totalsOn(agent, AROUND_THE_GAP)).toEqual(WITH_THE_GAP);
		const november = await totalsOn(
			agent,
			['2025-10-31', '2025-11-01', '2025-11-14', '2025-11-15'],
			daysOf('2025-10-31', '2025-11-15'),
		);
		expect(november).toEqual(['2500.00', '5010.00', '5010.00', '5000.00']);
	});

	it('keeps a balance on every day, from the statement it lies in, when a payment is gone from statements that follow on', async () => {
		const {agent} = await createOwner();
		const next: Stated = {
			opens: ['2025-01-01', '900.00'],
			closes: ['2025-01-31', '950.00'],
			rows: [
				['2025-01-10', '80.00'],
				['2025-01-31', '-30.00'],
			],
		};
		const [, later] = await importEach(agent, [BEFORE_FILE, fileOf(next)]);
		const days = ['2024-12-15', '2024-12-31', '2025-01-05', '2025-01-15', '2025-01-31'];
		const read = () => totalsOn(agent, days, daysOf('2024-12-15', '2025-01-31'));
		expect(await read()).toEqual(['900.00', '900.00', '900.00', '980.00', '950.00']);

		await importTables().transactions.delete({importId: later.id, bookingDate: '2025-01-10'});

		expect(await read()).toEqual(['900.00', '900.00', '980.00', '980.00', '950.00']);
		const everyDay = await trendOf(agent, daysOf('2024-12-15', '2025-01-31'));
		expect(everyDay.filter(({total}) => total === null)).toEqual([]);
	});
});
