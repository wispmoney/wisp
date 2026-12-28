import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'EmptyAccountNames20261228180000';

describe('EmptyAccountNames migration', () => {
	it('empties every stored name, keeps everything else about the accounts, and runs again without a change', async () => {
		const ds = getApp().get(DataSource);
		const named = await createOwner();
		await createOwner();
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await runner.query(`UPDATE "accounts" SET "name" = 'Example Name' WHERE "id" = $1`, [named.id]);
			const accountsWithName = () => runner.query(`SELECT "id" FROM "accounts" WHERE "name" <> ''`);
			const rows = () => runner.query(`SELECT "id", ctid::text FROM "accounts" ORDER BY "id"`);
			const fingerprintRest = await fingerprinterOverPreMigrationColumns(runner, ['accounts'], ['name']);
			const rest = await fingerprintRest();
			expect(await accountsWithName()).toContainEqual({id: named.id});

			await migration!.up(runner);
			expect(await accountsWithName()).toEqual([]);
			expect(await fingerprintRest()).toEqual(rest);

			const migrated = await rows();
			await migration!.up(runner);
			expect(await rows()).toEqual(migrated);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
