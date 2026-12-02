import {DataSource} from 'typeorm';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const MIGRATION_NAME = 'AddImportReminders20261205090000';
const COLUMNS = ['importReminderDay', 'importRemindersUnanswered', 'importReminderSentAt', 'importReminderToken'];

describe('AddImportReminders migration', () => {
	it('leaves every existing reminder off, keeps the accounts’ other fields, and refuses a code two reminders share', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {connection, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const second = await fixtures.createBankAccount(connection, {name: 'Second account'});

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			for (const column of COLUMNS) expect(await runner.hasColumn('bank_accounts', column)).toBe(false);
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
