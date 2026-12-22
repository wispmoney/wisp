import type {BankImportSummary} from '@wisp/contracts';

import {EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {addBankAccount, importTables, removeImport} from '../../utils/bank-import-data';
import {debit, localAccountStatement, revolutStatement} from '../../utils/bank-import-files';
import {importFiles, sendFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';

enableFileImportE2e();

describe('Banks of imported accounts', () => {
	jest.setTimeout(60_000);

	it("refuses a statement whose BIC is another bank's than its local account number's account records, and imports one stating no BIC there", async () => {
		const {id: ownerId, agent} = await createOwner();
		const first = await importFiles(agent, [
			localAccountStatement('EXMPDEFF', [debit('5.00', '2026-10-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;

		const refused = await importFiles(agent, [
			localAccountStatement(null, [debit('5.00', '2026-10-22', 'Example Shop')]),
			localAccountStatement('EXMPNL2A', [debit('5.00', '2026-10-22', 'Example Shop')]),
		]).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(1);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);

		const older = await importFiles(agent, [
			localAccountStatement('EXMPNL2A', [debit('3.00', '2026-10-01', 'Example Shop')]),
			localAccountStatement('EXMPDEFF', [debit('4.00', '2026-10-25', 'Example Shop')]),
		]).expect(422);
		expect(older.body).toMatchObject({code: 'account_bank_conflict', file: 1});

		const unnamed = await importFiles(agent, [
			localAccountStatement(null, [debit('7.00', '2026-11-20', 'Example Shop')]),
		]).expect(201);
		expect(unnamed.body).toMatchObject({rowsAdded: 1, accounts: [{id: account.id, created: false}]});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
	});

	it('keeps the bank an account made from files first takes while it has rows, whatever later imports give or remove', async () => {
		const {agent} = await createOwner();
		const first = await importFiles(agent, [
			localAccountStatement(null, [debit('1.00', '2026-09-01', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const mistaken = await importFiles(agent, [
			localAccountStatement('EXMPNL2A', [debit('2.00', '2026-09-10', 'Example Shop')]),
		]).expect(201);
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPNL2A',
		});

		await removeImport(agent, mistaken.body.id);

		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPNL2A',
		});
		const other = await importFiles(agent, [
			localAccountStatement('EXMPDEFF', [debit('3.00', '2026-09-20', 'Example Shop')]),
		]).expect(422);
		expect(other.body).toMatchObject({code: 'account_bank_conflict', file: 1});

		await importFiles(agent, [revolutStatement([['2026-10-27', '-7.00', 'EUR']])])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': account.id}))
			.expect(201);
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPNL2A',
		});
		const hidden = await importFiles(agent, [
			localAccountStatement('EXMPBEBB', [debit('8.00', '2026-10-28', 'Example Shop')]),
		]).expect(422);
		expect(hidden.body).toMatchObject({code: 'account_bank_conflict', file: 1});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(2);
	});

	it('forgets the bank of an account made from files with its account when removing an import leaves it no rows', async () => {
		const {id: ownerId, agent} = await createOwner();
		const mistaken = await importFiles(agent, [
			localAccountStatement('EXMPNL2A', [debit('2.00', '2026-09-10', 'Example Shop')]),
		]).expect(201);

		await removeImport(agent, mistaken.body.id);

		expect(await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}})).toBe(0);
		const next = await importFiles(agent, [
			localAccountStatement('EXMPDEFF', [debit('3.00', '2026-09-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (next.body as BankImportSummary).accounts;
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
	});

	it('keeps the bank of an account made from files when the import that gave it goes with a removed bank connection', async () => {
		const {agent} = await createOwner();
		const syncedAccount = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const mixed = await importFiles(agent, [
			Buffer.from(camt053([{entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: '2026-10-15'}]}])),
			localAccountStatement('EXMPDEFF', [debit('2.00', '2026-10-15', 'Example Shop')]),
		]).expect(201);
		const local = (mixed.body as BankImportSummary).accounts.find(({id}) => id !== syncedAccount.id)!;
		expect(await importTables().bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});

		await agent
			.delete(`/bank-connections/${syncedAccount.connectionId}`)
			.send({confirmation: 'DELETE'})
			.expect(204);

		expect(await importTables().imports.countBy({id: mixed.body.id})).toBe(0);
		expect(await importTables().transactions.countBy({bankAccountId: local.id})).toBe(1);
		const unnamed = await importFiles(agent, [
			localAccountStatement(null, [debit('3.00', '2026-10-20', 'Example Shop')]),
		]).expect(201);
		expect(await importTables().bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
		await removeImport(agent, unnamed.body.id);

		expect(await importTables().bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
		const other = await importFiles(agent, [
			localAccountStatement('EXMPBEBB', [debit('4.00', '2026-10-25', 'Example Shop')]),
		]).expect(422);
		expect(other.body).toMatchObject({code: 'account_bank_conflict', file: 1});
	});

	it('refuses a drop whose statements give one local account number two banks, even as copies of one statement', async () => {
		const {id: ownerId, agent} = await createOwner();
		const fee = () => [debit('5.00', '2026-10-20', 'Monthly fee')];

		const fresh = await importFiles(agent, [
			localAccountStatement('EXMPDEFF', fee()),
			localAccountStatement('EXMPNL2A', fee()),
		]).expect(422);
		expect(fresh.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}})).toBe(0);

		const first = await importFiles(agent, [
			localAccountStatement(null, [debit('9.00', '2026-09-20', 'Monthly fee')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const refused = await importFiles(agent, [
			localAccountStatement('EXMPDEFF', fee()),
			localAccountStatement('EXMPNL2A', fee()),
		]).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(1);
	});

	it('refuses a drop whose statements for different account numbers give the account chosen for them two banks', async () => {
		const {id: ownerId, agent} = await createOwner();
		await addBankAccount(agent, {iban: 'DE89370400440532013000'}, {bankName: 'Example Bank DE'});
		const first = await importFiles(agent, [
			localAccountStatement(null, [debit('9.00', '2026-09-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const bankCodeStatement = Buffer.from(
			camt053([
				{
					otherId: '37040044/0532013000',
					servicerBic: 'EXMPNL2A',
					entries: [debit('6.00', '2026-10-21', 'Example Shop')],
				},
			]),
		);
		const files = [
			localAccountStatement('EXMPDEFF', [debit('5.00', '2026-10-20', 'Example Shop')]),
			bankCodeStatement,
		];
		const choices = JSON.stringify({'Example Bank DE:EUR': account.id});

		const preview = sendFiles(agent, '/bank-imports/preview', files, {accountChoices: choices});
		expect((await preview.expect(422)).body).toMatchObject({code: 'account_bank_conflict', file: 2});
		const refused = await importFiles(agent, files).field('accountChoices', choices).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(1);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);
	});

	it("imports a statement once, into one account, whether or not each copy states its bank's BIC or its branch", async () => {
		const {agent} = await createOwner();
		const copy = (servicerBic: string | null) =>
			localAccountStatement(
				servicerBic,
				[
					debit('10.00', '2026-10-20', 'Example Shop'),
					{amount: '10.00', indicator: 'CRDT', bookingDate: '2026-10-20', info: 'Example Refund'},
				],
				{opening: '100.00', closing: '100.00'},
			);
		const first = await importFiles(agent, [copy(null)]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		expect(first.body).toMatchObject({rowsAdded: 2});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});

		const again = await importFiles(agent, [copy('EXMPDEFF'), copy('EXMPDEFFXXX'), copy(null)]).expect(201);

		expect(again.body).toMatchObject({rowsAdded: 0, accounts: [{id: account.id, created: false}]});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'bic:EXMPDEFF',
		});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(2);
	});
});
