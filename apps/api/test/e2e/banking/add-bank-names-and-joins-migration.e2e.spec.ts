import {DataSource, QueryRunner} from 'typeorm';

import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {tableFingerprinter} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddBankNamesAndJoins20261213090000';

describe('AddBankNamesAndJoins migration', () => {
	it("spells each named bank from the owner's connections, the built-in banks, the owner's layouts or its key, and records each account's last day of an import", async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {owner, connection} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const bank = await fixtures.createConnection(owner, {aspspName: ' Example  Bank', aspspCountry: 'DE'});
		const synced = await fixtures.createBankAccount(bank);
		const files = await fixtures.createConnection(owner, {
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
		});
		const [fromConnection, builtIn, fromLayout, fromKey, byBic, unnamed] = await Promise.all(
			['a', 'b', 'c', 'd', 'e', 'f'].map((suffix) =>
				fixtures.createBankAccount(files, {providerAccountId: `file-bank:${suffix}:EUR`}),
			),
		);
		const identities: Array<[string, string | null]> = [
			[synced.id, 'name:example bank'],
			[fromConnection.id, 'name:example bank'],
			[builtIn.id, 'name:revolut'],
			[fromLayout.id, 'name:credit union of example'],
			[fromKey.id, 'name:local bank'],
			[byBic.id, 'bic:EXMPDEFF'],
			[unnamed.id, null],
		];
		for (const [id, bankIdentity] of identities) {
			await ds.query(`UPDATE "bank_accounts" SET "bankIdentity" = $2 WHERE "id" = $1`, [id, bankIdentity]);
		}
		await ds.query(
			`INSERT INTO "bank_import_layouts" ("accountId", "layout", "bankName") VALUES ($1, '{}'::jsonb, $2)`,
			[owner.id, ' Credit Union of  Example '],
		);
		const imports = ds.getRepository(BankImport);
		const importOf = (bankAccountIds: string[], hash: string) =>
			imports.save({
				accountId: owner.id,
				bankConnectionId: files.id,
				fileHash: hash.repeat(64),
				format: 'csv',
				filesCount: 1,
				rowsParsed: 3,
				rowsAdded: 3,
				rowsAlreadyPresent: 0,
				dateFrom: '2026-03-01',
				dateTo: '2026-03-20',
				bankAccountIds,
				createdBankAccountIds: bankAccountIds,
			});
		const twoAccounts = await importOf([fromConnection.id, builtIn.id], 'a');
		const oneAccount = await importOf([fromKey.id], 'b');
		for (const [bankAccount, bookingDate, importId] of [
			[fromConnection, '2026-03-02', twoAccounts.id],
			[fromConnection, '2026-03-09', twoAccounts.id],
			[builtIn, '2026-03-20', twoAccounts.id],
			[fromKey, '2026-03-15', oneAccount.id],
		] as const) {
			await fixtures.createTransaction(bankAccount, {amount: '-2.00', bookingDate, importId});
		}

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('bank_accounts', 'bankName')).toBe(false);
			expect(await runner.hasColumn('bank_imports', 'accountLastDays')).toBe(false);
			expect(await runner.hasTable('bank_account_kept_apart')).toBe(false);
			const fingerprints = await tableFingerprinter(
				runner,
				['bank_accounts', 'bank_connections', 'bank_transactions', 'bank_imports'],
				['bankName', 'accountLastDays'],
			);
			const before = await fingerprints();

			await migration!.up(runner);

			const migrated = {
				names: {
					[synced.id]: 'Example Bank',
					[fromConnection.id]: 'Example Bank',
					[builtIn.id]: 'Revolut',
					[fromLayout.id]: 'Credit Union of Example',
					[fromKey.id]: 'local bank',
					[byBic.id]: null,
					[unnamed.id]: null,
				},
				lastDays: {
					[twoAccounts.id]: [
						{bankAccountId: fromConnection.id, date: '2026-03-09'},
						{bankAccountId: builtIn.id, date: '2026-03-20'},
					].sort((a, b) => a.bankAccountId.localeCompare(b.bankAccountId)),
					// One account's last day is the import's own.
					[oneAccount.id]: [],
				},
			};
			const read = async () => ({
				names: Object.fromEntries(
					(
						(await runner.query(`SELECT "id", "bankName" FROM "bank_accounts" WHERE "id" = ANY($1)`, [
							identities.map(([id]) => id),
						])) as Array<{id: string; bankName: string | null}>
					).map(({id, bankName}) => [id, bankName]),
				),
				lastDays: Object.fromEntries(
					(
						(await runner.query(`SELECT "id", "accountLastDays" FROM "bank_imports" WHERE "id" = ANY($1)`, [
							[twoAccounts.id, oneAccount.id],
						])) as Array<{id: string; accountLastDays: unknown}>
					).map(({id, accountLastDays}) => [id, accountLastDays]),
				),
			});
			expect(await read()).toEqual(migrated);
			expect(await fingerprints()).toEqual(before);
			expect(await runner.hasTable('bank_account_kept_apart')).toBe(true);

			const writes = await countWrites(runner, () => migration!.up(runner));
			expect(writes).toBe(0);
			expect(await read()).toEqual(migrated);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
			await fixtures.connections.delete([connection.id, bank.id, files.id]);
		}
	});
});

/** How many `bank_accounts` and `bank_imports` rows `work` updates, counted by triggers the caller's transaction rolls back. */
async function countWrites(runner: QueryRunner, work: () => Promise<void>): Promise<number> {
	await runner.query(`CREATE TABLE "migration_test_writes" ("id" uuid)`);
	await runner.query(
		`CREATE FUNCTION "migration_test_count_write"() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN INSERT INTO "migration_test_writes" VALUES (NEW."id"); RETURN NEW; END $$`,
	);
	for (const table of ['bank_accounts', 'bank_imports']) {
		await runner.query(
			`CREATE TRIGGER "migration_test_count_write" BEFORE UPDATE ON "${table}"
			FOR EACH ROW EXECUTE FUNCTION "migration_test_count_write"()`,
		);
	}
	await work();
	const [{count}] = (await runner.query(`SELECT count(*)::int AS "count" FROM "migration_test_writes"`)) as Array<{
		count: number;
	}>;
	return count;
}
