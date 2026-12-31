import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {countWrites} from '../../utils/migration-utils';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddRemovedBankPeriods20261231090000';

describe('AddRemovedBankPeriods migration', () => {
	it('adds an empty column without writing a row, and the statements of the version before still work beside it', async () => {
		const ds = getApp().get(DataSource);
		const {bankData} = await createOwner({bankData: [{accounts: [{balance: '900.00'}]}]});
		const [{id}] = bankData[0].bankAccounts;
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration.down(runner);
			expect(await runner.hasColumn('bank_accounts', 'removedBankPeriods')).toBe(false);
			const columns = (
				(await runner.query(
					`SELECT string_agg(quote_ident(column_name), ', ') AS "names" FROM information_schema.columns
					WHERE table_name = 'bank_accounts' AND column_name <> 'id'`,
				)) as Array<{names: string}>
			)[0].names;
			const fingerprints = await fingerprinterOverPreMigrationColumns(
				runner,
				['bank_accounts', 'accounts', 'bank_connections', 'bank_transactions', 'bank_imports'],
				[],
			);
			const before = await fingerprints();

			const writes = await countWrites(runner, ['bank_accounts'], () => migration.up(runner));

			expect(writes).toBe(0);
			expect(await fingerprints()).toEqual(before);
			const [copied] = (await runner.query(
				`INSERT INTO "bank_accounts" (${columns}) SELECT ${columns} FROM "bank_accounts" WHERE "id" = $1
				RETURNING "id", "removedBankPeriods"`,
				[id],
			)) as Array<{id: string; removedBankPeriods: unknown}>;
			expect(copied.removedBankPeriods).toBeNull();
			const period = {from: '2025-06-01', through: '2025-06-30', shown: null, own: null};
			await runner.query(`UPDATE "bank_accounts" SET "removedBankPeriods" = $2 WHERE "id" = $1`, [
				copied.id,
				JSON.stringify([period]),
			]);
			await runner.query(`UPDATE "bank_accounts" SET "currentBalanceAmount" = 950 WHERE "id" = $1`, [copied.id]);
			await migration.up(runner);
			expect(
				await runner.query(`SELECT "removedBankPeriods" FROM "bank_accounts" WHERE "id" = $1`, [copied.id]),
			).toEqual([{removedBankPeriods: [period]}]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
