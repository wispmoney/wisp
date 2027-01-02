import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddAccountCurrencyNoteClosedFor20270102090000';

describe('AddAccountCurrencyNoteClosedFor migration', () => {
	it('adds the column as the entity describes it, leaves what is stored alone, runs again without a write and rolls back', async () => {
		const ds = getApp().get(DataSource);
		const owner = await createOwner({bankData: [{accounts: [{}]}]});
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns
				WHERE table_name = 'accounts' AND column_name = 'currencyNoteClosedFor'`,
			);
		const closedFor = () =>
			runner.query(`SELECT "currencyNoteClosedFor" AS "currency" FROM "accounts" WHERE "id" = $1`, [owner.id]);
		await runner.startTransaction();
		try {
			const fromEntity = await schema();
			expect(fromEntity).toHaveLength(1);
			const fingerprint = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts', 'bank_connections', 'bank_accounts'],
				['currencyNoteClosedFor'],
			);
			const before = await fingerprint();

			await migration.down(runner);
			expect(await schema()).toEqual([]);
			await migration.up(runner);
			expect(await schema()).toEqual(fromEntity);
			expect(await closedFor()).toEqual([{currency: null}]);
			expect(await fingerprint()).toEqual(before);

			await runner.query(`UPDATE "accounts" SET "currencyNoteClosedFor" = 'EUR' WHERE "id" = $1`, [owner.id]);
			await migration.up(runner);
			expect(await closedFor()).toEqual([{currency: 'EUR'}]);

			await migration.down(runner);
			expect(await schema()).toEqual([]);
			expect(await fingerprint()).toEqual(before);
			await migration.up(runner);
			expect(await schema()).toEqual(fromEntity);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
