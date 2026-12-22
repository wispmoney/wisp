import {type BankImportSummary, type TestBankAccountInput} from '@wisp/contracts';

import {BankAccount} from '@modules/banking/bank-account.entity';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {invalidRequest} from '../../utils/auth-utils';
import {
	addBankAccount,
	balanceFields,
	fileConnection,
	importTables,
	ownerRows,
	removeImport,
	setProviderFields,
} from '../../utils/bank-import-data';
import {OTHER_STATEMENT, type RevolutRow, STATEMENT_FILES, revolutStatement} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner, storeBankData} from '../../utils/owner';

enableFileImportE2e();

const SYNCED_REVOLUT_ROWS = [
	['2026-03-01', '-40.00'],
	['2026-03-04', '-41.00'],
	['2026-03-07', '-42.00'],
	['2026-03-10', '-43.00'],
] as const;
const UNSTORED_EUR_ROWS = [
	['2026-03-02', '-3.10', 'EUR'],
	['2026-03-03', '-3.20', 'EUR'],
	['2026-03-05', '-3.30', 'EUR'],
	['2026-03-06', '-3.40', 'EUR'],
	['2026-03-08', '-3.50', 'EUR'],
] as const;

describe('Bank import account questions', () => {
	jest.setTimeout(60_000);

	const syncedRevolut = (account: TestBankAccountInput = {}): TestBankAccountInput => ({
		...account,
		transactions: SYNCED_REVOLUT_ROWS.map(([bookingDate, amount]) => ({bookingDate, amount})),
	});

	const statementWithoutAccount = revolutStatement(UNSTORED_EUR_ROWS);

	it.each<{problem: string; file: Buffer; choices: (ids: Record<'dollar' | 'ofAnotherOwner', string>) => string}>([
		{problem: 'a choice that is not JSON', file: statementWithoutAccount, choices: () => 'Revolut:EUR'},
		{problem: 'a list of choices', file: statementWithoutAccount, choices: () => '["Revolut:EUR"]'},
		{
			problem: 'a choice for a currency the statement lacks',
			file: statementWithoutAccount,
			choices: () => JSON.stringify({'Revolut:USD': 'new'}),
		},
		{
			problem: 'a choice that is neither an account nor a new one',
			file: statementWithoutAccount,
			choices: () => JSON.stringify({'Revolut:EUR': 'other'}),
		},
		{
			problem: "another owner's account",
			file: statementWithoutAccount,
			choices: ({ofAnotherOwner}) => JSON.stringify({'Revolut:EUR': ofAnotherOwner}),
		},
		{
			problem: 'an account in another currency',
			file: statementWithoutAccount,
			choices: ({dollar}) => JSON.stringify({'Revolut:EUR': dollar}),
		},
		{
			problem: 'a choice for a statement that names its account',
			file: STATEMENT_FILES[2],
			choices: () => JSON.stringify({'Revolut:EUR': 'new'}),
		},
	])('refuses $problem as the answer to an account question, writing nothing', async ({file, choices}) => {
		const {id: ownerId, agent} = await createOwner();
		const other = await createOwner();
		await importFile(agent, STATEMENT_FILES[0]);
		await storeBankData(agent, {bankName: 'Revolut', accounts: [syncedRevolut()]});
		const dollar = await addBankAccount(agent, {currency: 'USD'});
		const ofAnotherOwner = await addBankAccount(other.agent);
		const storedBefore = await ownerRows(ownerId);
		const accountsBefore = await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}});

		const mismatch = await importFiles(agent, [file])
			.field('accountChoices', choices({dollar: dollar.id, ofAnotherOwner: ofAnotherOwner.id}))
			.expect(422);

		expect(mismatch.body).toMatchObject({code: 'target_account_mismatch', file: null});
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);
		expect(await ownerRows(ownerId)).toEqual(storedBefore);
		expect(await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}})).toBe(accountsBefore);
		expect(await ownerRows(other.id)).toEqual([]);
	});

	it.each([
		{
			problem: 'names an account and answers a question',
			fields: (accountId: string) => ({
				bankAccountId: accountId,
				accountChoices: JSON.stringify({'Revolut:EUR': accountId}),
			}),
			refusal: invalidRequest('accountChoices', 'Send bankAccountId or accountChoices, not both.'),
		},
		{
			problem: 'carries a column mapping',
			fields: () => ({mapping: '{}'}),
			refusal: invalidRequest('mapping', 'Unexpected field.'),
		},
	])('refuses an import that $problem, writing nothing', async ({fields, refusal: expected}) => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, syncedRevolut(), {bankName: 'Revolut'});
		const storedBefore = await ownerRows(ownerId);

		const refused = await importFiles(agent, [statementWithoutAccount]).field(fields(synced.id)).expect(400);

		expect(refused.body).toEqual(expected);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await ownerRows(ownerId)).toEqual(storedBefore);
	});

	it('refuses a statement that names no account when it overlaps the synced account of its bank without one stored row, and imports it where the owner chooses', async () => {
		const {id: ownerId, agent} = await createOwner();
		await importFile(agent, STATEMENT_FILES[0]);
		const fileAccount = await importTables().bankAccounts.findOneByOrFail({
			bankConnection: {accountId: ownerId, provider: 'file'},
		});
		const {
			bankAccounts: [synced],
		} = await storeBankData(agent, {
			bankName: 'Revolut',
			accounts: [
				syncedRevolut({alias: 'Example spending', cashAccountType: 'CACC', maskedIdentifier: '*4300'}),
				{name: 'Example closed EUR', isActive: false},
			],
		});
		await setProviderFields(synced.id, {details: 'Example details'});
		await addBankAccount(agent, {currency: 'USD'});
		const statement = revolutStatement([
			...UNSTORED_EUR_ROWS,
			['2026-03-20', '-3.60', 'EUR'],
			['2026-03-02', '-9.00', 'GBP'],
		]);
		const storedBefore = await ownerRows(ownerId);
		const accountsBefore = await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}});

		const refused = await importFiles(agent, [statement]).expect(409);

		expect(refused.body).toEqual({
			statusCode: 409,
			message: expect.any(String),
			code: 'target_account_unconfirmed',
			file: null,
			accountQuestions: [
				{
					bank: 'Revolut',
					currency: 'EUR',
					candidates: [
						{
							bankAccountId: synced.id,
							name: 'Main account',
							details: 'Example details',
							alias: 'Example spending',
							cashAccountType: 'CACC',
							maskedIdentifier: '*4300',
							currency: 'EUR',
							bankName: 'Revolut',
							imported: false,
						},
						{
							bankAccountId: fileAccount.id,
							name: 'NL91 ABNA 0417 1643 00',
							details: null,
							alias: null,
							cashAccountType: null,
							maskedIdentifier: null,
							currency: 'EUR',
							bankName: 'Unknown bank',
							imported: true,
						},
					],
					newAccount: true,
					layoutPreview: null,
				},
			],
		});
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);
		expect(await ownerRows(ownerId)).toEqual(storedBefore);
		expect(await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}})).toBe(accountsBefore);

		const syncedRowsBefore = await importTables().transactions.find({
			where: {bankAccountId: synced.id},
			order: {id: 'ASC'},
		});

		const chosen = await importFiles(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': fileAccount.id}))
			.expect(201);

		expect(chosen.body).toMatchObject({
			rowsParsed: 7,
			rowsAdded: 7,
			accounts: [
				{id: fileAccount.id, name: 'NL91 ABNA 0417 1643 00', currency: 'EUR', created: false},
				{name: 'Revolut GBP', currency: 'GBP', created: true},
			],
		});
		expect(
			await importTables().transactions.countBy({bankAccountId: fileAccount.id, importId: chosen.body.id}),
		).toBe(6);
		expect(await importTables().transactions.find({where: {bankAccountId: synced.id}, order: {id: 'ASC'}})).toEqual(
			syncedRowsBefore,
		);
	});

	it('refuses a statement that names no account when only a coincidental few of its rows within the dates the synced account holds are stored there, also when bank sync has stopped reporting that account', async () => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, syncedRevolut({isActive: false}), {bankName: 'Revolut'});
		const storedBefore = await ownerRows(ownerId);

		const refused = await importFiles(agent, [
			revolutStatement([...UNSTORED_EUR_ROWS, ['2026-03-04', '-41.00', 'EUR']]),
		]).expect(409);

		expect(refused.body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [{bank: 'Revolut', currency: 'EUR', candidates: [{bankAccountId: synced.id}]}],
		});
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await ownerRows(ownerId)).toEqual(storedBefore);
		expect(await fileConnection(ownerId)).toBeNull();
	});

	it.each<{name: string; rows: readonly RevolutRow[]; added: number}>([
		{
			name: 'at least half of its rows within the dates the account holds are stored there',
			rows: [
				...SYNCED_REVOLUT_ROWS.slice(0, 3).map(([day, amount]) => [day, amount, 'EUR'] as const),
				...UNSTORED_EUR_ROWS.slice(0, 3),
			],
			added: 3,
		},
		{
			name: 'it lies entirely after the dates the account holds',
			rows: UNSTORED_EUR_ROWS.map(([day, amount, currency]) => [day.replace('-03-0', '-03-2'), amount, currency]),
			added: 5,
		},
		{
			name: 'fewer than 5 of its rows fall within the dates the account holds',
			rows: [...UNSTORED_EUR_ROWS.slice(0, 4), ['2026-03-11', '-3.50', 'EUR']],
			added: 5,
		},
	])(
		'imports a statement that names no account into the synced account of its bank when $name',
		async ({rows, added}) => {
			const {agent} = await createOwner();
			const synced = await addBankAccount(agent, syncedRevolut(), {bankName: 'Revolut'});

			const response = await importFiles(agent, [revolutStatement(rows)]).expect(201);

			expect(response.body).toMatchObject({rowsAdded: added, accounts: [{id: synced.id, created: false}]});
			expect(
				await importTables().transactions.countBy({bankAccountId: synced.id, importId: response.body.id}),
			).toBe(added);
		},
	);

	it('asks once for every statement whose account needs a choice, and imports each as answered', async () => {
		const {id: ownerId, agent} = await createOwner();
		const inputs = [
			{name: 'Example EUR two', currency: 'EUR'},
			{name: 'Example EUR three', currency: 'EUR'},
			{name: 'Example EUR one', currency: 'EUR'},
			syncedRevolut({name: 'Example GBP', currency: 'GBP'}),
		];
		const {bankAccounts} = await storeBankData(agent, {bankName: 'Revolut', accounts: inputs});
		const [two, three, one, pound] = bankAccounts.map(({id}, index) => ({...inputs[index], id}));
		const euroAccounts = [one, three, two];
		const statement = revolutStatement([
			['2026-03-02', '-5.00', 'EUR'],
			['2026-03-03', '-6.00', 'EUR'],
			...UNSTORED_EUR_ROWS.map(([day, amount]) => [day, amount, 'GBP'] as const),
		]);
		const candidate = (account: {id: string; name?: string; currency?: string}) => ({
			bankAccountId: account.id,
			name: account.name,
			currency: account.currency,
			bankName: 'Revolut',
			imported: false,
		});

		const refused = await importFiles(agent, [statement]).expect(409);

		expect(refused.body).toMatchObject({
			code: 'ambiguous_target_account',
			file: null,
			accountQuestions: [
				{bank: 'Revolut', currency: 'EUR', candidates: euroAccounts.map(candidate), newAccount: true},
				{bank: 'Revolut', currency: 'GBP', candidates: [candidate(pound)], newAccount: true},
			],
		});
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await fileConnection(ownerId)).toBeNull();
		const poundRows = () =>
			importTables().transactions.find({where: {bankAccountId: pound.id}, order: {id: 'ASC'}});
		const poundRowsBefore = await poundRows();

		const answered = await importFiles(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': euroAccounts[1].id, 'Revolut:GBP': 'new'}))
			.expect(201);

		expect(answered.body).toMatchObject({
			rowsAdded: 7,
			accounts: [
				{id: euroAccounts[1].id, created: false},
				{name: 'Revolut GBP', currency: 'GBP', created: true},
			],
		});
		const poundFileAccount = await importTables().bankAccounts.findOneByOrFail({id: answered.body.accounts[1].id});
		expect(poundFileAccount.providerAccountId).toBe('file-bank:Revolut:GBP');
		expect(await importTables().transactions.countBy({bankAccountId: poundFileAccount.id})).toBe(5);
		expect(await importTables().transactions.countBy({bankAccountId: euroAccounts[1].id})).toBe(2);
		expect(await importTables().transactions.countBy({bankAccountId: euroAccounts[0].id})).toBe(0);
		expect(await poundRows()).toEqual(poundRowsBefore);

		const again = await importFiles(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': euroAccounts[1].id, 'Revolut:GBP': 'new'}))
			.expect(201);
		expect(again.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 7,
			accounts: [
				{id: euroAccounts[1].id, created: false},
				{id: poundFileAccount.id, created: false},
			],
		});

		const fileCandidate = (account: BankAccount) => ({
			bankAccountId: account.id,
			name: account.name,
			bankName: 'Revolut',
			imported: true,
		});
		const euroStatement = revolutStatement([['2026-03-02', '-5.00', 'EUR']]);
		const euroNew = await importFiles(agent, [euroStatement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': 'new'}))
			.expect(201);
		const euroFileAccount = await importTables().bankAccounts.findOneByOrFail({id: euroNew.body.accounts[0].id});
		expect(euroFileAccount.providerAccountId).toBe('file-bank:Revolut:EUR');
		const askedAgain = await importFiles(agent, [statement]).expect(409);
		expect(askedAgain.body).toMatchObject({
			code: 'ambiguous_target_account',
			accountQuestions: [
				{
					bank: 'Revolut',
					currency: 'EUR',
					candidates: [...euroAccounts.map(candidate), fileCandidate(euroFileAccount)],
					newAccount: false,
				},
				{
					bank: 'Revolut',
					currency: 'GBP',
					candidates: [candidate(pound), fileCandidate(poundFileAccount)],
					newAccount: false,
				},
			],
		});
	});

	it('records a drop into a synced and an imported-files account under the synced connection, and refuses a drop reaching two synced connections', async () => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN});

		const mixed = await importFiles(agent, [STATEMENT_FILES[0], OTHER_STATEMENT]).expect(201);

		expect(mixed.body).toMatchObject({rowsAdded: 5});
		expect(await importTables().imports.findOneByOrFail({id: mixed.body.id})).toMatchObject({
			bankConnectionId: synced.connectionId,
		});
		const files = (await fileConnection(ownerId))!;
		await agent.delete(`/bank-connections/${files.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await importTables().transactions.countBy({bankAccountId: synced.id, importId: mixed.body.id})).toBe(3);
		await removeImport(agent, mixed.body.id);
		expect(await importTables().transactions.countBy({bankAccountId: synced.id})).toBe(0);

		await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN});
		const refused = await importFiles(agent, [STATEMENT_FILES[0], OTHER_STATEMENT]).expect(422);
		expect(refused.body).toMatchObject({code: 'multiple_bank_connections', file: null});
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await importTables().transactions.countBy({bankAccountId: synced.id})).toBe(0);

		const other = await createOwner();
		const othersSynced = await addBankAccount(other.agent, {iban: EXAMPLE_IBAN});
		const stated = Buffer.from(
			camt053([
				{
					iban: OTHER_EXAMPLE_IBAN,
					servicerBic: 'EXAMPLEXX',
					opening: '100.00',
					closing: '70.00',
					entries: [
						{amount: '10.00', reference: 'OTHER-1', bookingDate: '2026-03-05'},
						{amount: '20.00', reference: 'OTHER-2', bookingDate: '2026-03-06'},
					],
				},
			]),
		);
		const recorded = await importFiles(other.agent, [STATEMENT_FILES[0], stated]).expect(201);
		const fileAccountId = (recorded.body as BankImportSummary).accounts.find(({created}) => created)!.id;
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '70.00000000'});

		await other.agent
			.delete(`/bank-connections/${othersSynced.connectionId}`)
			.send({confirmation: 'DELETE'})
			.expect(204);

		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
		expect(await balanceFields(fileAccountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
	});
});
