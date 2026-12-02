import {DataSource} from 'typeorm';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const MIGRATION_NAME = 'AddImportReminders20261205090000';
const COLUMNS = ['importReminderDay', 'importRemindersUnanswered', 'importReminderSentAt', 'importReminderToken'];

describe('AddImportReminders migration', () => {
	it('leaves every existing reminder off and the reminder step out of older accounts’ setup, keeps the other fields, and refuses a code two reminders share', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {owner, connection, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const second = await fixtures.createBankAccount(connection, {name: 'Second account'});

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			for (const column of COLUMNS) expect(await runner.hasColumn('bank_accounts', column)).toBe(false);
			expect(await runner.hasColumn('accounts', 'importReminderStep')).toBe(false);
			const accounts = (): Promise<Array<{state: Record<string, unknown>}>> =>
				runner.query(
					'SELECT to_jsonb(a) AS state FROM bank_accounts a WHERE a."id" = ANY($1) ORDER BY a."id"',
					[[bankAccount.id, second.id]],
				);
			const before = await accounts();

			await migration!.up(runner);

			const reminders = async () => (await accounts()).map(({state}) => COLUMNS.map((column) => state[column]));
			expect(await reminders()).toEqual([
				[null, 0, null, null],
				[null, 0, null, null],
			]);
			const withoutReminders = (states: Array<{state: Record<string, unknown>}>) =>
				states.map(({state}) =>
					Object.fromEntries(Object.entries(state).filter(([key]) => !COLUMNS.includes(key))),
				);
			expect(withoutReminders(await accounts())).toEqual(withoutReminders(before));

			// The account made before the migration finished setup without the step; one made after it gets it.
			const steps = async (ids: string[]) =>
				(
					(await runner.query(
						'SELECT "importReminderStep" FROM "accounts" WHERE "id" = ANY($1) ORDER BY "createdAt"',
						[ids],
					)) as {importReminderStep: boolean}[]
				).map(({importReminderStep}) => importReminderStep);
			const [later] = (await runner.query(
				`INSERT INTO "accounts" ("email", "password", "name") VALUES ('later@example.test', 'x', 'Later')
				RETURNING "id"`,
			)) as {id: string}[];
			expect(await steps([owner.id, later.id])).toEqual([false, true]);

			const token = 'A'.repeat(43);
			await runner.query(
				`UPDATE "bank_accounts" SET "importReminderDay" = 5, "importReminderToken" = $2 WHERE "id" = $1`,
				[bankAccount.id, token],
			);
			await migration!.up(runner);
			expect((await reminders()).map(([day]) => day).sort()).toEqual([5, null]);

			await runner.query('SAVEPOINT shared_code');
			await expect(
				runner.query(`UPDATE "bank_accounts" SET "importReminderToken" = $2 WHERE "id" = $1`, [
					second.id,
					token,
				]),
			).rejects.toThrow(/idx_bank_accounts_import_reminder_token/);
			await runner.query('ROLLBACK TO SAVEPOINT shared_code');
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
			await fixtures.connections.delete(connection.id);
		}
	});
});
