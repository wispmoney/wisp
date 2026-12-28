import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddClosedTasks20261229090000';

describe('AddClosedTasks migration', () => {
	it('adds the table as the entity describes it, leaves what is stored alone, and runs again without a write', async () => {
		const ds = getApp().get(DataSource);
		const owner = await createOwner({bankData: [{accounts: [{name: 'Example Account'}]}]});
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT column_name AS name, data_type AS type, character_maximum_length::text AS size, is_nullable AS nullable
				FROM information_schema.columns WHERE table_name = 'closed_tasks'
				UNION ALL SELECT regexp_replace(indexname, '^PK_.*', 'primary key'), regexp_replace(indexdef, 'PK_[0-9a-f]+', 'primary key'), NULL, NULL
				FROM pg_indexes WHERE tablename = 'closed_tasks'
				UNION ALL SELECT 'foreign key', pg_get_constraintdef(oid), NULL, NULL
				FROM pg_constraint WHERE conrelid = to_regclass('closed_tasks') AND contype = 'f'
				ORDER BY 1, 2`,
			);
		const store = () =>
			runner.query(
				`INSERT INTO "closed_tasks" ("accountId", "kind", "subjectId", "state", "closedAt") VALUES ($1, 'homeScreen', $1, '{}', '2027-01-04T09:00:00Z')`,
				[owner.id],
			);
		await runner.startTransaction();
		try {
			const fromEntity = await schema();
			await migration.down(runner);
			expect(await schema()).toEqual([]);
			const fingerprint = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts', 'bank_connections', 'bank_accounts'],
				[],
			);
			const before = await fingerprint();

			await migration.up(runner);

			expect(await schema()).toEqual(fromEntity);
			expect(await fingerprint()).toEqual(before);
			await store();
			await migration.up(runner);
			expect(await runner.query(`SELECT "kind", "state" FROM "closed_tasks"`)).toEqual([
				{kind: 'homeScreen', state: {}},
			]);

			await migration.down(runner);
			expect(await fingerprint()).toEqual(before);
			await migration.up(runner);
			await store();
			await runner.query(`DELETE FROM "accounts" WHERE "id" = $1`, [owner.id]);
			expect(await runner.query(`SELECT 1 FROM "closed_tasks"`)).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
