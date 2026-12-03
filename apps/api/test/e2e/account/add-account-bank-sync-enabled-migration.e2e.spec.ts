import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'AddAccountBankSyncEnabled20261202090000';

describe('AddAccountBankSyncEnabled migration', () => {
	it('keeps bank sync for every existing account, keeps its other fields, and starts new accounts without it', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('accounts', 'bankSyncEnabled')).toBe(false);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;
			const before = await state(existing.id);

			await migration!.up(runner);

			const {bankSyncEnabled, ...rest} = await state(existing.id);
			expect(bankSyncEnabled).toBe(true);
			expect(rest).toEqual(before);

			const [{id: created}] = await runner.query(
				`INSERT INTO "accounts" ("name", "email", "password") VALUES ('New', 'new-migration@example.test', 'x') RETURNING "id"`,
			);
			expect((await state(created)).bankSyncEnabled).toBe(false);

			await migration!.up(runner);
			expect((await state(existing.id)).bankSyncEnabled).toBe(true);
			expect((await state(created)).bankSyncEnabled).toBe(false);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
