import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'AddDataExportsAndAiSwitch20261204090000';

describe('AddDataExportsAndAiSwitch migration', () => {
	it('keeps AI categorization on for every existing account, and adds exports that go with their account', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('accounts', 'aiCategorizationEnabled')).toBe(false);
			expect(await runner.hasTable('data_exports')).toBe(false);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;
			const before = await state(existing.id);

			await migration!.up(runner);
			await migration!.up(runner);

			const {aiCategorizationEnabled, ...rest} = await state(existing.id);
			expect(aiCategorizationEnabled).toBe(true);
			expect(rest).toEqual(before);

			const [{id}] = await runner.query(
				`INSERT INTO "data_exports" ("accountId") VALUES ($1) RETURNING "id", "status"`,
				[existing.id],
			);
			expect(
				await runner.query(`SELECT "status", "content", "expiresAt" FROM "data_exports" WHERE "id" = $1`, [id]),
			).toEqual([{status: 'building', content: null, expiresAt: null}]);
			await runner.query(`DELETE FROM "accounts" WHERE "id" = $1`, [existing.id]);
			expect(await runner.query(`SELECT 1 FROM "data_exports" WHERE "id" = $1`, [id])).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
