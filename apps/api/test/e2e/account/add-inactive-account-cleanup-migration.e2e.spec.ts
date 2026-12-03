import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'AddInactiveAccountCleanup20261206153000';

describe('AddInactiveAccountCleanup migration', () => {
	it('starts every existing account counting unused time from the day it runs, with no warning sent', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('accounts', 'inactivityCountsFrom')).toBe(false);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;
			const before = await state(existing.id);
			const [{today}] = await runner.query(`SELECT CURRENT_DATE::text AS "today"`);

			await migration!.up(runner);
			await migration!.up(runner);

			const {inactivityCountsFrom, inactivityFirstWarningOn, inactivitySecondWarningOn, ...rest} = await state(
				existing.id,
			);
			expect({inactivityCountsFrom, inactivityFirstWarningOn, inactivitySecondWarningOn}).toEqual({
				inactivityCountsFrom: today,
				inactivityFirstWarningOn: null,
				inactivitySecondWarningOn: null,
			});
			expect(rest).toEqual(before);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
