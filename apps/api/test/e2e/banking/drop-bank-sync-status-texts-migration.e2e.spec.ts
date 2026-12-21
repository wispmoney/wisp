import {DataSource} from 'typeorm';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'DropBankSyncStatusTexts20261221200000';

describe('DropBankSyncStatusTexts migration', () => {
	it('drops both texts, keeps every other value, runs again without a change and rolls back to empty columns', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {connection} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const textColumns = () =>
			runner.query(
				`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
				WHERE (table_name, column_name) IN (('bank_connections', 'lastSyncError'), ('bank_sync_runs', 'errorMessage'))
				ORDER BY 1`,
			);
		const storedTexts = () =>
			runner.query(
				`SELECT connection."lastSyncError", run."errorMessage" FROM "bank_sync_runs" run
				JOIN "bank_connections" connection ON connection."id" = run."bankConnectionId"
				WHERE connection."id" = $1`,
				[connection.id],
			);
		const restored = [
			{
				table_name: 'bank_connections',
				column_name: 'lastSyncError',
				data_type: 'text',
				is_nullable: 'YES',
				column_default: null,
			},
			{
				table_name: 'bank_sync_runs',
				column_name: 'errorMessage',
				data_type: 'text',
				is_nullable: 'YES',
				column_default: null,
			},
		];
		await runner.startTransaction();
		try {
			await runner.query(
				`INSERT INTO "bank_sync_runs" ("bankConnectionId", "status", "transactionsFetched") VALUES ($1, 'FAILED', 3)`,
				[connection.id],
			);
			const fingerprint = await fingerprinterOverPreMigrationColumns(
				runner,
				['bank_connections', 'bank_sync_runs', 'bank_accounts', 'bank_transactions'],
				['lastSyncError', 'errorMessage'],
			);
			const kept = await fingerprint();

			await migration!.down(runner);
			expect(await textColumns()).toEqual(restored);
			await runner.query(`UPDATE "bank_connections" SET "lastSyncError" = 'Example text' WHERE "id" = $1`, [
				connection.id,
			]);
			await runner.query(`UPDATE "bank_sync_runs" SET "errorMessage" = 'Example text'`);

			await migration!.up(runner);
			expect(await textColumns()).toEqual([]);
			expect(await fingerprint()).toEqual(kept);
			await migration!.up(runner);
			expect(await textColumns()).toEqual([]);
			expect(await fingerprint()).toEqual(kept);

			await migration!.down(runner);
			await migration!.down(runner);
			expect(await textColumns()).toEqual(restored);
			expect(await storedTexts()).toEqual([{lastSyncError: null, errorMessage: null}]);
			expect(await fingerprint()).toEqual(kept);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
			await fixtures.connections.delete(connection.id);
		}
	});
});
