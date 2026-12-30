import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'DropAccountNames20261230100000';

describe('DropAccountNames migration', () => {
	it('drops every stored name and nothing else, and its way back gives each account an empty name', async () => {
		const ds = getApp().get(DataSource);
		const owner = await createOwner();
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			const column = () =>
				runner.query(
					`SELECT "data_type", "character_maximum_length", "is_nullable", "column_default"
					FROM information_schema.columns WHERE "table_name" = 'accounts' AND "column_name" = 'name'`,
				);
			const names = () => runner.query(`SELECT DISTINCT "name" FROM "accounts"`);
			const store = (columns: string, values: string) =>
				runner.query(`INSERT INTO "accounts" (${columns}) VALUES (${values})`);
			const restored = [
				{
					data_type: 'character varying',
					character_maximum_length: 255,
					is_nullable: 'NO',
					column_default: "''::character varying",
				},
			];
			expect(await column()).toEqual([]);

			await migration!.down(runner);
			expect(await column()).toEqual(restored);
			expect(await names()).toEqual([{name: ''}]);
			await store('"name", "email", "password"', `'Example Name', 'named@example.test', 'x'`);
			await store('"email", "password"', `'unnamed@example.test', 'x'`);
			await runner.query(`UPDATE "accounts" SET "name" = 'Example Name' WHERE "id" = $1`, [owner.id]);
			const fingerprintRest = await fingerprinterOverPreMigrationColumns(runner, ['accounts'], ['name']);
			const rest = await fingerprintRest();

			await migration!.up(runner);
			expect(await column()).toEqual([]);
			expect(await fingerprintRest()).toEqual(rest);
			await migration!.up(runner);
			expect(await fingerprintRest()).toEqual(rest);

			await migration!.down(runner);
			await migration!.down(runner);
			expect(await column()).toEqual(restored);
			expect(await names()).toEqual([{name: ''}]);
			expect(await fingerprintRest()).toEqual(rest);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
