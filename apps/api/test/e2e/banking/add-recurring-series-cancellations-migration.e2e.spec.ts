import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddRecurringSeriesCancellations20261226120000';

describe('AddRecurringSeriesCancellations migration', () => {
	it('adds the table as the entity describes it, leaves what is stored alone, and runs again without a write', async () => {
		const ds = getApp().get(DataSource);
		const owner = await createOwner();
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT column_name AS name, data_type AS type, character_maximum_length::text AS size, is_nullable AS nullable
				FROM information_schema.columns WHERE table_name = 'recurring_series_cancellations'
				UNION ALL SELECT regexp_replace(indexname, '^PK_.*', 'primary key'), regexp_replace(indexdef, 'PK_[0-9a-f]+', 'primary key'), NULL, NULL
				FROM pg_indexes WHERE tablename = 'recurring_series_cancellations'
				UNION ALL SELECT 'foreign key', pg_get_constraintdef(oid), NULL, NULL
				FROM pg_constraint WHERE conrelid = to_regclass('recurring_series_cancellations') AND contype = 'f'
				ORDER BY 1, 2`,
			);
		const store = () =>
			runner.query(
				`INSERT INTO "recurring_series_cancellations" ("accountId", "seriesKey", "cancelledOn", "cadence", "amountKind") VALUES ($1, 'example-series', '2026-10-17', 'MONTHLY', 'FIXED')`,
				[owner.id],
			);
		await runner.startTransaction();
		try {
			const fromEntity = await schema();
			await migration.down(runner);
			expect(await schema()).toEqual([]);
			await runner.query(
				`INSERT INTO "recurring_series_hides" ("accountId", "seriesKey") VALUES ($1, 'example-series')`,
				[owner.id],
			);
			const fingerprint = await fingerprinterOverPreMigrationColumns(
				runner,
				['recurring_series_hides', 'accounts'],
				[],
			);
			const before = await fingerprint();

			await migration.up(runner);

			expect(await schema()).toEqual(fromEntity);
			expect(await fingerprint()).toEqual(before);
			await store();
			await migration.up(runner);
			expect(
				await runner.query(
					`SELECT "transactionIds", "cancelledOn"::text FROM "recurring_series_cancellations"`,
				),
			).toEqual([{transactionIds: [], cancelledOn: '2026-10-17'}]);

			await migration.down(runner);
			expect(await fingerprint()).toEqual(before);
			await migration.up(runner);
			await store();
			await runner.query(`DELETE FROM "accounts" WHERE "id" = $1`, [owner.id]);
			expect(await runner.query(`SELECT 1 FROM "recurring_series_cancellations"`)).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
