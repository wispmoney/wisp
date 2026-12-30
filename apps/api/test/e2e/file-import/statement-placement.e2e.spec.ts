import {INestApplication} from '@nestjs/common';
import type {BankImportAccountQuestion, TestBankAccountInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {bicBankIdentity} from '@modules/banking/bank-identity';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';
import {BankImportRefusalError} from '@modules/file-import/bank-import-refusal.error';
import {
	ACCOUNT_CHOICE_NEW,
	ParsedStatements,
	PlacementRequest,
	StatementPlacementService,
} from '@modules/file-import/importing/statement-placement.service';
import {NormalizedRow, NormalizedStatement} from '@modules/file-import/parsers/parse-result';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, exampleNlIban} from '../../fixtures/statement-file.fixture';
import {getApp} from '../../setup/e2e.setup';
import {addBankAccount, importTables, setProviderFields} from '../../utils/bank-import-data';
import {EXAMPLE_IBAN_HASH} from '../../utils/bank-import-files';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';

// IBAN: FR1420041010050500013M02606 is a published example: bank 20041, branch 01005, account 0500013M026, key 06.
const FR_IBAN = 'FR1420041010050500013M02606';
const FR_BANK_CODE_ACCOUNT = '20041 01005 0500013M026';
const DE_BANK_CODE_ACCOUNT = '37040044/0532013000';

const STORED_ROWS = [
	['2026-03-01', '-40.00'],
	['2026-03-04', '-41.00'],
	['2026-03-07', '-42.00'],
	['2026-03-10', '-43.00'],
] as const;
const OTHER_ROWS = [
	['2026-03-02', '-3.10'],
	['2026-03-03', '-3.20'],
	['2026-03-05', '-3.30'],
	['2026-03-06', '-3.40'],
	['2026-03-08', '-3.50'],
] as const;
type Row = readonly [day: string, amount: string];
type StatementFields = Partial<Omit<NormalizedStatement, 'rows'>> & {rows?: readonly Row[]};

function statement({rows = [['2026-03-02', '-1.00']], ...fields}: StatementFields): NormalizedStatement {
	return {
		format: 'camt053',
		layout: null,
		accountIban: null,
		accountOtherId: null,
		bank: null,
		servicerBic: null,
		accountCurrency: 'EUR',
		sequenceNumber: null,
		entriesSkipped: 0,
		openingBalance: null,
		closingBalance: null,
		...fields,
		rows: rows.map(([bookingDate, amount]): NormalizedRow => ({
			bookingDate,
			valueDate: null,
			transactionDate: null,
			amount,
			creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
			currency: fields.accountCurrency ?? 'EUR',
			balanceAfter: null,
			bankReference: null,
			counterpartyName: null,
			counterpartyIban: null,
			remittanceInformation: null,
			description: 'Example Shop',
			bankTransactionCode: null,
			bankTransactionSubCode: null,
			referenceNumber: null,
		})),
	};
}

const revolut = (fields: StatementFields = {}) => statement({format: 'revolutCsv', bank: 'Revolut', ...fields});
const local = (servicerBic: string | null, fields: StatementFields = {}) =>
	statement({accountOtherId: '001234', servicerBic, ...fields});
const LEARNED_BANKS = {card: 'Example Card Bank', table: 'Example Bank'};
const learned = (layout: keyof typeof LEARNED_BANKS, fields: StatementFields = {}) =>
	statement({format: 'csv', layout, ...fields});
const stored = (rows: readonly Row[] = STORED_ROWS): Pick<TestBankAccountInput, 'transactions'> => ({
	transactions: rows.map(([bookingDate, amount]) => ({bookingDate, amount})),
});
const choose = (choices: Record<string, string>): PlacementRequest => ({
	accountChoices: new Map(Object.entries(choices)),
});

type Outcome =
	| {accounts: Array<{id: string} | {created: string}>; matching: string[]}
	| {code: string; file: number | null; questions: BankImportAccountQuestion[]};

describe('StatementPlacementService', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let placement: StatementPlacementService;
	let writer: AccountHistoryWriterService;

	beforeAll(() => {
		app = getApp();
		placement = app.get(StatementPlacementService);
		writer = app.get(AccountHistoryWriterService);
	});

	function parsed(statements: readonly NormalizedStatement[]): ParsedStatements {
		return {
			statements,
			evidenceFiles: new Map(statements.map((stated, index) => [stated, index + 1])),
			learnedBanks: new Map(Object.entries(LEARNED_BANKS)),
			headerlessLayouts: new Set(),
		};
	}

	async function planFor(ownerId: string, statements: readonly NormalizedStatement[], request?: PlacementRequest) {
		return placement.plan(ownerId, parsed(statements), request);
	}

	const heldAccounts = (ownerId: string) =>
		importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}});

	async function outcomeOf(place: () => Promise<Exclude<Outcome, {code: string}>>): Promise<Outcome> {
		try {
			return await place();
		} catch (error) {
			if (!(error instanceof BankImportRefusalError)) throw error;
			const {file, accountQuestions} = error.details as {
				file: number | null;
				accountQuestions?: BankImportAccountQuestion[];
			};
			return {code: error.code, file, questions: accountQuestions ?? []};
		}
	}

	async function placeForPreviewAndImport(
		ownerId: string,
		statements: readonly NormalizedStatement[],
		request?: PlacementRequest,
	): Promise<Outcome> {
		const before = await heldAccounts(ownerId);
		const previewed = await outcomeOf(async () => {
			const found = await placement.preview(await planFor(ownerId, statements, request));
			return {
				accounts: found.map(({account, newAccount}) =>
					account ? {id: account.id} : {created: newAccount.name},
				),
				matching: found.map(({matching}) => matching),
			};
		});
		expect(await heldAccounts(ownerId)).toBe(before);
		const imported = await outcomeOf(async () => {
			const plan = await planFor(ownerId, statements, request);
			const placed = await writer.write(ownerId, plan.locks, (write) => placement.place(write, plan));
			return {
				accounts: placed.map(({account, created}) => (created ? {created: account.name!} : {id: account.id})),
				matching: placed.map(({matching}) => matching),
			};
		});
		const madeWhenRefused = 'code' in imported ? (await heldAccounts(ownerId)) - before : 0;
		expect({...imported, madeWhenRefused}).toEqual({...previewed, madeWhenRefused: 0});
		return imported;
	}

	async function nameBankOf(agent: TestAgent, bankAccountId: string, bankName: string): Promise<void> {
		const {bankConnection} = await importTables().bankAccounts.findOneOrFail({
			where: {id: bankAccountId},
			relations: {bankConnection: true},
		});
		await agent
			.patch(`/bank-connections/${bankConnection.id}/accounts/${bankAccountId}`)
			.set('Origin', ORIGIN)
			.send({bankName})
			.expect(200);
	}

	const importedAccounts = (ownerId: string) =>
		importTables().bankAccounts.find({
			where: {bankConnection: {accountId: ownerId, provider: 'file'}},
			order: {createdAt: 'ASC'},
		});

	it.each([
		{name: 'its IBAN', reported: {iban: 'nl91 abna 0417 1643 00'}, hashed: {}},
		{name: 'its identification hash', reported: {}, hashed: {identificationHash: EXAMPLE_IBAN_HASH}},
	])(
		"places a statement in the owner's synced account recognized by $name, also when an imported account has that IBAN",
		async ({reported, hashed}) => {
			const {id: ownerId, agent} = await createOwner();
			const other = await createOwner();
			await addBankAccount(other.agent, {iban: EXAMPLE_IBAN});
			const named = [statement({accountIban: EXAMPLE_IBAN})];
			expect(await placeForPreviewAndImport(ownerId, named)).toEqual({
				accounts: [{created: 'NL91 ABNA 0417 1643 00'}],
				matching: ['statementBetweenNumberings'],
			});
			await addBankAccount(agent, {iban: EXAMPLE_IBAN, currency: 'USD'});
			const synced = await addBankAccount(agent, reported);
			await setProviderFields(synced.id, hashed);

			expect(await placeForPreviewAndImport(ownerId, named)).toEqual({
				accounts: [{id: synced.id}],
				matching: ['confirmedStatement'],
			});
		},
	);

	it('makes one imported account per account a statement names and currency, and places later statements there', async () => {
		const {id: ownerId} = await createOwner();
		const statements = [
			statement({accountIban: EXAMPLE_IBAN}),
			statement({accountIban: EXAMPLE_IBAN, accountCurrency: 'USD'}),
			local(null),
			revolut(),
		];

		expect(await placeForPreviewAndImport(ownerId, statements)).toEqual({
			accounts: [
				{created: 'NL91 ABNA 0417 1643 00'},
				{created: 'NL91 ABNA 0417 1643 00'},
				{created: '001234'},
				{created: 'Revolut EUR'},
			],
			matching: ['statementBetweenNumberings', 'statementBetweenNumberings', 'plainStatement', 'plainStatement'],
		});

		const accounts = await importedAccounts(ownerId);
		const byProviderId = new Map(accounts.map((account) => [account.providerAccountId, account]));
		const made = [
			`file:${EXAMPLE_IBAN}:EUR`,
			`file:${EXAMPLE_IBAN}:USD`,
			'file:001234:EUR',
			'file-bank:Revolut:EUR',
		].map((providerAccountId) => byProviderId.get(providerAccountId));
		expect(accounts).toHaveLength(4);
		expect(made.map((account) => [account?.iban, account?.currency])).toEqual([
			[EXAMPLE_IBAN, 'EUR'],
			[EXAMPLE_IBAN, 'USD'],
			[null, 'EUR'],
			[null, 'EUR'],
		]);
		expect(await placeForPreviewAndImport(ownerId, statements)).toMatchObject({
			accounts: made.map((account) => ({id: account?.id})),
		});
	});

	it('places a statement that names no account by its bank, however spelled, and currency: in the active synced account, else the imported account the owner gave that bank, else the first import made for it', async () => {
		const {id: ownerId, agent} = await createOwner();
		const spelled = (bank: string) => [learned('table', {bank})];
		await placeForPreviewAndImport(ownerId, spelled('example  BANK'));
		await placeForPreviewAndImport(ownerId, [local(null)]);
		const [first, bankless] = await importedAccounts(ownerId);
		expect(await placeForPreviewAndImport(ownerId, spelled('Example Bank'))).toMatchObject({
			accounts: [{id: first.id}],
		});

		await nameBankOf(agent, first.id, 'Another Bank');
		await nameBankOf(agent, bankless.id, 'Example Bank');
		expect(await placeForPreviewAndImport(ownerId, spelled('Example Bank'))).toMatchObject({
			accounts: [{id: bankless.id}],
		});

		const atBank = {bankName: ' example bank '};
		const closed = await addBankAccount(agent, {isActive: false}, atBank);
		await addBankAccount(agent, {currency: 'USD'}, atBank);
		expect(await placeForPreviewAndImport(ownerId, spelled('Example Bank'))).toEqual({
			accounts: [{id: closed.id}],
			matching: ['plainStatement'],
		});
		const active = await addBankAccount(agent, {}, atBank);
		expect(await placeForPreviewAndImport(ownerId, spelled('Example Bank'))).toMatchObject({
			accounts: [{id: active.id}],
		});
	});

	it('places a statement of a renamed bank in the account saved under its earlier list name, and one under the name the bank gives itself in an account of its own', async () => {
		const {id: ownerId} = await createOwner();
		const named = (bank: string) => [statement({format: 'csv', bank})];
		await placeForPreviewAndImport(ownerId, named('Santander Bank Polska'));
		expect(await placeForPreviewAndImport(ownerId, named('Erste Bank Polska'))).toMatchObject({
			accounts: [{created: 'Erste Bank Polska EUR'}],
		});
		const [before, own] = await importedAccounts(ownerId);
		for (const [bank, account] of [
			['Erste Bank Polska (Santander)', before],
			['Santander Bank Polska', before],
			['Erste Bank Polska', own],
		] as const)
			expect(await placeForPreviewAndImport(ownerId, named(bank))).toMatchObject({accounts: [{id: account.id}]});
	});

	it.each<{name: string; rows: readonly Row[]}>([
		{
			name: 'half of its overlapping rows are stored',
			rows: [...STORED_ROWS.slice(0, 3), ...OTHER_ROWS.slice(0, 3)],
		},
		{name: 'only 4 of its rows overlap', rows: [...OTHER_ROWS.slice(0, 4), ['2026-03-11', '-3.50']]},
	])('places a statement by its bank unasked when $name', async ({rows}) => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, stored(), {bankName: 'Revolut'});

		expect(await placeForPreviewAndImport(ownerId, [revolut({rows})])).toEqual({
			accounts: [{id: synced.id}],
			matching: ['plainStatement'],
		});
	});

	it.each<{name: string; rows: readonly Row[]; isActive: boolean}>([
		{name: 'none of 5 overlapping rows is', rows: OTHER_ROWS, isActive: true},
		{name: 'fewer than half are', rows: [...STORED_ROWS.slice(1, 2), ...OTHER_ROWS], isActive: true},
		{name: 'none is in an account the bank stopped reporting', rows: OTHER_ROWS, isActive: false},
	])('asks about a statement placed by its bank when too few of its rows are stored: $name', async (example) => {
		const {id: ownerId, agent} = await createOwner();
		const {rows, isActive} = example;
		const synced = await addBankAccount(agent, {...stored(), isActive}, {bankName: 'Revolut'});

		expect(await placeForPreviewAndImport(ownerId, [revolut({rows})])).toMatchObject({
			code: 'target_account_unconfirmed',
			file: null,
			questions: [
				{
					bank: 'Revolut',
					currency: 'EUR',
					candidates: [{bankAccountId: synced.id}],
					newAccount: true,
					layoutPreview: null,
				},
			],
		});
	});

	it("places a statement named by a bank code and account number in the synced account whose IBAN holds them, asks when its rows are not there, listing that bank's accounts first, and then keeps to the new account the owner chose", async () => {
		const {id: ownerId, agent} = await createOwner();
		const french = await addBankAccount(agent, {iban: FR_IBAN, ...stored()}, {bankName: 'Example Bank FR'});
		const german = await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN}, {bankName: 'Example Bank DE'});
		const belgian = await addBankAccount(agent, {alias: 'Example BE bills'}, {bankName: 'Example Bank BE'});
		await addBankAccount(agent, {currency: 'USD'}, {bankName: 'Example Bank FR'});
		await addBankAccount(agent, {isActive: false}, {bankName: 'Example Bank FR'});
		await placeForPreviewAndImport(ownerId, [local(null)]);
		const [importedFr] = await importedAccounts(ownerId);
		await nameBankOf(agent, importedFr.id, 'Example Bank FR');
		const ofFrench = (rows: readonly Row[]) => [
			statement({format: 'ofx', accountOtherId: FR_BANK_CODE_ACCOUNT, rows}),
		];

		expect(await placeForPreviewAndImport(ownerId, ofFrench(STORED_ROWS))).toEqual({
			accounts: [{id: french.id}],
			matching: ['confirmedStatement'],
		});
		expect(
			await placeForPreviewAndImport(ownerId, [
				statement({format: 'mt940', accountOtherId: DE_BANK_CODE_ACCOUNT}),
			]),
		).toEqual({accounts: [{id: german.id}], matching: ['confirmedStatement']});

		const asked = await placeForPreviewAndImport(ownerId, ofFrench(OTHER_ROWS));
		expect(asked).toMatchObject({
			code: 'target_account_unconfirmed',
			questions: [
				{
					bank: 'Example Bank FR',
					candidates: [french, importedFr, belgian, german].map(({id}) => ({bankAccountId: id})),
					newAccount: true,
				},
			],
		});

		const answer = choose({'Example Bank FR:EUR': ACCOUNT_CHOICE_NEW});
		expect(await placeForPreviewAndImport(ownerId, ofFrench(OTHER_ROWS), answer)).toEqual({
			accounts: [{created: FR_BANK_CODE_ACCOUNT}],
			matching: ['plainStatement'],
		});
		const chosen = (await importedAccounts(ownerId)).at(-1)!;
		expect(await placeForPreviewAndImport(ownerId, ofFrench(OTHER_ROWS))).toMatchObject({
			accounts: [{id: chosen.id}],
		});
	});

	it("asks about an IBAN a saved layout read when the account it names holds none of its rows, and trusts a built-in reader's", async () => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN, ...stored()});
		const imported = await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN, ...stored()}, {statementFiles: true});
		await setProviderFields(imported.id, {providerAccountId: `file:${OTHER_EXAMPLE_IBAN}:EUR`});
		const card = (accountIban: string, rows: readonly Row[]) => learned('card', {accountIban, rows});

		for (const [accountIban, {id}, matching] of [
			[EXAMPLE_IBAN, synced, 'confirmedStatement'],
			[OTHER_EXAMPLE_IBAN, imported, 'plainStatement'],
		] as const) {
			expect(await placeForPreviewAndImport(ownerId, [card(accountIban, STORED_ROWS)])).toEqual({
				accounts: [{id}],
				matching: [matching],
			});
			expect(await placeForPreviewAndImport(ownerId, [card(accountIban, OTHER_ROWS)])).toMatchObject({
				code: 'target_account_unconfirmed',
				questions: [{bank: 'Example Card Bank', candidates: [{bankAccountId: id}, {}], newAccount: true}],
			});
			expect(await placeForPreviewAndImport(ownerId, [statement({accountIban, rows: OTHER_ROWS})])).toMatchObject(
				{accounts: [{id}]},
			);
		}

		const unanswerable = [
			[card(EXAMPLE_IBAN, OTHER_ROWS), statement({accountIban: EXAMPLE_IBAN})],
			[card(EXAMPLE_IBAN, OTHER_ROWS), card(OTHER_EXAMPLE_IBAN, OTHER_ROWS)],
		];
		for (const statements of unanswerable) {
			expect(await placeForPreviewAndImport(ownerId, statements)).toEqual({
				code: 'target_account_unconfirmed',
				file: null,
				questions: [],
			});
		}

		const answer = choose({'Example Card Bank:EUR': ACCOUNT_CHOICE_NEW});
		expect(await placeForPreviewAndImport(ownerId, [card(EXAMPLE_IBAN, OTHER_ROWS)], answer)).toEqual({
			accounts: [{created: 'Example Card Bank EUR'}],
			matching: ['plainStatement'],
		});
	});

	it('places two statements in the one new account the owner chose for a bank they spell differently', async () => {
		const {id: ownerId} = await createOwner();
		const statements = [
			learned('card', {accountIban: EXAMPLE_IBAN}),
			learned('table', {bank: 'EXAMPLE CARD BANK'}),
		];

		await placeForPreviewAndImport(ownerId, statements, choose({'Example Card Bank:EUR': ACCOUNT_CHOICE_NEW}));

		expect((await importedAccounts(ownerId)).map(({name}) => name)).toEqual(['Example Card Bank EUR']);
	});

	async function ownerOfNamedAccounts() {
		const {id: ownerId, agent} = await createOwner();
		const other = await createOwner();
		await placeForPreviewAndImport(ownerId, [statement({accountIban: exampleNlIban(1)})]);
		const [imported] = await importedAccounts(ownerId);
		const expired = await addBankAccount(agent, {iban: EXAMPLE_IBAN}, {status: 'EXPIRED'});
		const connected = await addBankAccount(agent);
		await setProviderFields(connected.id, {identificationHash: EXAMPLE_IBAN_HASH});
		const accountIds = {
			imported: imported.id,
			expired: expired.id,
			connected: connected.id,
			otherIban: (await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN})).id,
			dollar: (await addBankAccount(agent, {currency: 'USD'})).id,
			ofAnotherOwner: (await addBankAccount(other.agent, {iban: EXAMPLE_IBAN})).id,
			unknown: 'ffffffff-ffff-4fff-bfff-ffffffffffff',
		};
		return {ownerId, accountIds};
	}

	it('refuses a statement two synced accounts fit, and places it in the one the request names, whatever the case of its id', async () => {
		const {ownerId, accountIds} = await ownerOfNamedAccounts();
		const named = [statement({accountIban: EXAMPLE_IBAN})];

		expect(await placeForPreviewAndImport(ownerId, named)).toEqual({
			code: 'ambiguous_target_account',
			file: null,
			questions: [],
		});
		expect(await placeForPreviewAndImport(ownerId, named, {bankAccountId: accountIds.connected})).toEqual({
			accounts: [{id: accountIds.connected}],
			matching: ['confirmedStatement'],
		});
		const upperCase = accountIds.connected.toUpperCase();
		for (const request of [{bankAccountId: upperCase}, choose({'Revolut:EUR': upperCase})]) {
			const placed = 'bankAccountId' in request ? named : [revolut()];
			expect(await placeForPreviewAndImport(ownerId, placed, request)).toMatchObject({
				accounts: [{id: accountIds.connected}],
			});
		}
		const importedIban = [statement({accountIban: exampleNlIban(1)})];
		expect(await placeForPreviewAndImport(ownerId, importedIban, {bankAccountId: accountIds.imported})).toEqual({
			accounts: [{id: accountIds.imported}],
			matching: ['statementBetweenNumberings'],
		});
	});

	const NAMED = statement({accountIban: EXAMPLE_IBAN});
	it.each([
		{problem: "another owner's account", target: 'ofAnotherOwner', statements: [NAMED]},
		{
			problem: 'one account for the statements of two',
			target: 'expired',
			statements: [NAMED, statement({accountIban: OTHER_EXAMPLE_IBAN})],
		},
		{problem: 'an account in another currency', target: 'dollar', statements: [NAMED]},
		{problem: 'a synced account with another IBAN', target: 'otherIban', statements: [NAMED]},
		{problem: 'an imported account with another IBAN', target: 'imported', statements: [NAMED]},
		{problem: 'an account that does not exist', target: 'unknown', statements: [NAMED]},
	] as const)('refuses a request that names $problem', async ({target, statements}) => {
		const {ownerId, accountIds} = await ownerOfNamedAccounts();

		expect(await placeForPreviewAndImport(ownerId, statements, {bankAccountId: accountIds[target]})).toEqual({
			code: 'target_account_mismatch',
			file: null,
			questions: [],
		});
	});

	it.each([
		{problem: 'for a currency no statement has', choice: 'Revolut:USD', target: null},
		{problem: "of another owner's account", choice: 'Revolut:EUR', target: 'ofAnotherOwner'},
		{problem: 'of an account in another currency', choice: 'Revolut:EUR', target: 'dollar'},
	] as const)('refuses an answer $problem', async ({choice, target}) => {
		const {ownerId, accountIds} = await ownerOfNamedAccounts();
		const answer = choose({[choice]: target ? accountIds[target] : ACCOUNT_CHOICE_NEW});

		expect(await placeForPreviewAndImport(ownerId, [revolut()], answer)).toEqual({
			code: 'target_account_mismatch',
			file: null,
			questions: [],
		});
	});

	it('refuses an answer for a statement that names its account, and statements of two synced connections', async () => {
		const {id: ownerId, agent} = await createOwner();
		const answer = choose({'Revolut:EUR': ACCOUNT_CHOICE_NEW});
		expect(await placeForPreviewAndImport(ownerId, [NAMED], answer)).toMatchObject({
			code: 'target_account_mismatch',
		});

		await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN});
		expect(await placeForPreviewAndImport(ownerId, [NAMED, statement({accountIban: OTHER_EXAMPLE_IBAN})])).toEqual({
			code: 'multiple_bank_connections',
			file: null,
			questions: [],
		});
	});

	it('refuses statements that give one local account number two banks, naming the file of the second, and takes one that states none', async () => {
		const {id: ownerId, agent} = await createOwner();
		const conflictIn = (file: number) => ({code: 'account_bank_conflict', file, questions: []});
		const [german, dutch, unstated] = [local('EXMPDEFF'), local('EXMPNL2A'), local(null)];
		expect(await placeForPreviewAndImport(ownerId, [unstated, german, dutch])).toEqual(conflictIn(3));

		await placeForPreviewAndImport(ownerId, [unstated]);
		const [account] = await importedAccounts(ownerId);
		expect(await placeForPreviewAndImport(ownerId, [german, dutch])).toEqual(conflictIn(2));
		await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN}, {bankName: 'Example Bank DE'});
		expect(
			await placeForPreviewAndImport(
				ownerId,
				[german, statement({accountOtherId: DE_BANK_CODE_ACCOUNT, servicerBic: 'EXMPNL2A'})],
				choose({'Example Bank DE:EUR': account.id}),
			),
		).toEqual(conflictIn(2));

		await importTables().bankAccounts.update({id: account.id}, {bankIdentity: bicBankIdentity('EXMPDEFF')});
		expect(await placeForPreviewAndImport(ownerId, [unstated, dutch])).toEqual(conflictIn(2));
		expect(await placeForPreviewAndImport(ownerId, [unstated, german])).toMatchObject({
			accounts: [{id: account.id}],
		});
	});

	it('makes up to 100 imported accounts, refuses statements that would make more, and names two banks first when statements have both problems', async () => {
		const {id: ownerId} = await createOwner();
		const numbered = (...numbers: number[]) =>
			numbers.map((number) => statement({accountIban: exampleNlIban(number)}));
		const upTo = (count: number) => numbered(...Array.from({length: count}, (_, index) => index + 1));
		await placeForPreviewAndImport(ownerId, upTo(99));
		const pastLimit = {code: 'account_limit_reached', file: null, questions: []};

		expect(await placeForPreviewAndImport(ownerId, numbered(1, 100, 101))).toEqual(pastLimit);
		expect(
			await placeForPreviewAndImport(ownerId, [...numbered(100, 101), local('EXMPDEFF'), local('EXMPNL2A')]),
		).toEqual({code: 'account_bank_conflict', file: 4, questions: []});

		expect(await placeForPreviewAndImport(ownerId, numbered(1, 100))).toMatchObject({
			accounts: [{id: expect.any(String)}, {created: expect.any(String)}],
		});
		expect(await placeForPreviewAndImport(ownerId, numbered(101))).toEqual(pastLimit);
		expect(await placeForPreviewAndImport(ownerId, upTo(100))).toMatchObject({
			accounts: expect.not.arrayContaining([{created: expect.any(String)}]),
		});
	});

	it('looks again under the import locks: it takes an imported account made since, and refuses when a chosen account is gone or moved to another connection', async () => {
		const {id: ownerId, agent} = await createOwner();
		const place = (plan: Awaited<ReturnType<typeof planFor>>) =>
			writer.write(ownerId, plan.locks, (write) => placement.place(write, plan));
		const late = await planFor(ownerId, [revolut()]);
		await placeForPreviewAndImport(ownerId, [revolut()]);
		const [imported] = await importedAccounts(ownerId);
		expect(await place(late)).toEqual([
			expect.objectContaining({account: expect.objectContaining({id: imported.id}), created: false}),
		]);

		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const toImported = await planFor(ownerId, [revolut()], choose({'Revolut:EUR': imported.id}));
		const toSynced = await planFor(ownerId, [NAMED, local(null)]);
		await importTables().bankAccounts.update({id: imported.id}, {bankConnection: {id: synced.connectionId}});
		await importTables().bankAccounts.delete({id: synced.id});
		const held = await heldAccounts(ownerId);

		for (const plan of [toImported, toSynced]) {
			await expect(place(plan)).rejects.toMatchObject({code: 'import_not_saved'});
		}
		expect(await heldAccounts(ownerId)).toBe(held);
	});
});
