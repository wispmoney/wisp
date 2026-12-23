import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';

describe('AddBankLogos migration', () => {
	it('creates the table the app reads, runs again without losing a logo, and removes it on the way down', async () => {
		const ds = getApp().get(DataSource);
		const migration = ds.migrations.find(({name}) => name === 'AddBankLogos20261224090000');
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const columns = () =>
			runner.query(
				`SELECT "column_name", "data_type", "character_maximum_length", "is_nullable", "column_default"
				FROM information_schema.columns WHERE "table_name" = 'bank_logos' ORDER BY "column_name"`,
			);
		const key = () =>
			runner.query(
				`SELECT "conname", pg_get_constraintdef("oid") AS "definition" FROM pg_constraint
				WHERE "conrelid" = 'bank_logos'::regclass AND "contype" = 'p'`,
			);
		await runner.startTransaction();
		try {
			const synchronized = {columns: await columns(), key: await key()};
			await migration!.down(runner);
			expect(await runner.hasTable('bank_logos')).toBe(false);

			await migration!.up(runner);
			expect({columns: await columns(), key: await key()}).toEqual(synchronized);

			await runner.query(
				`INSERT INTO "bank_logos" VALUES ('NL', 'Example Bank', '\\x01', 'colour-v2', repeat('a', 64), now())`,
			);
			await migration!.up(runner);
			expect(await runner.query(`SELECT "name" FROM "bank_logos" WHERE "name" = 'Example Bank'`)).toHaveLength(1);

			await migration!.down(runner);
			expect(await runner.hasTable('bank_logos')).toBe(false);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
