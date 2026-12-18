import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddBankAccountJoinUndos20261218150000';

describe('AddBankAccountJoinUndos migration', () => {
	it('adds the join undo tables as the entities describe them, changes no other table, and runs again without a write', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {owner, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const [shop] = await fixtures.createTransactions(bankAccount, [bookedRow('2026-08-12', '-50.00')]);
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT table_name, column_name, data_type, character_maximum_length, is_nullable, column_default
				FROM information_schema.columns WHERE table_name LIKE 'bank_account_join_undo%'
				UNION ALL SELECT tablename, indexname, indexdef, NULL, NULL, NULL FROM pg_indexes
				WHERE tablename LIKE 'bank_account_join_undo%'
				UNION ALL SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid), NULL, NULL, NULL
				FROM pg_constraint WHERE conrelid::regclass::text LIKE 'bank_account_join_undo%'
				ORDER BY 1, 2, 3`,
			);
		const kept = async () =>
			(
				(await runner.query(`SELECT "transactionId" FROM "bank_account_join_undo_rows" ORDER BY 1`)) as Array<{
					transactionId: string;
				}>
			).map(({transactionId}) => transactionId);
		const record = async (ownerId: Account['id']) => {
			const [{id}] = (await runner.query(
				`INSERT INTO "bank_account_join_undos" ("accountId", "importedBankAccountId", "syncedBankAccountId", "before")
				VALUES ($1, gen_random_uuid(), $2, '{}'::jsonb) RETURNING "id"`,
				[ownerId, bankAccount.id],
			)) as Array<{id: string}>;
			await runner.query(
				`INSERT INTO "bank_account_join_undo_rows" ("undoId", "transactionId", "before", "tagIds")
				VALUES ($1, $2, '{}'::jsonb, '{}')`,
				[id, shop.id],
			);
			expect(await kept()).toEqual([shop.id]);
			return id;
		};
		await runner.startTransaction();
		try {
			const fromEntities = await schema();
			const fingerprintOthers = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts', 'bank_connections', 'bank_accounts', 'bank_transactions', 'bank_imports'],
				[],
			);
			const others = await fingerprintOthers();
			await migration!.down(runner);
			expect(await schema()).toEqual([]);

			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			const undoId = await record(owner.id);

			const fingerprintUndos = await fingerprinterOverPreMigrationColumns(
				runner,
				['bank_account_join_undos', 'bank_account_join_undo_rows'],
				[],
			);
			const undos = await fingerprintUndos();
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await fingerprintUndos()).toEqual(undos);
			expect(await fingerprintOthers()).toEqual(others);

			await runner.query(`DELETE FROM "bank_account_join_undos" WHERE "id" = $1`, [undoId]);
			expect(await kept()).toEqual([]);
			await record(owner.id);
			await runner.query(`DELETE FROM "accounts" WHERE "id" = $1`, [owner.id]);
			expect(await runner.query(`SELECT 1 FROM "bank_account_join_undos"`)).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
