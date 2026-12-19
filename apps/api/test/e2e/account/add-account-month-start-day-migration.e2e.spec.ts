import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddAccountMonthStartDay20261218130000';

describe('AddAccountMonthStartDay migration', () => {
	it('starts every account’s months on the 1st, keeps the day within a month, changes nothing else, runs again without a write and rolls back', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const {owner} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
				WHERE table_name = 'accounts' AND column_name = 'monthStartDay'
				UNION ALL SELECT conname, pg_get_constraintdef(oid), NULL, NULL FROM pg_constraint
				WHERE conrelid = 'accounts'::regclass AND conname = 'chk_accounts_month_start_day'
				ORDER BY 1`,
			);
		const startDays = async () =>
			(
				(await runner.query(`SELECT DISTINCT "monthStartDay" FROM "accounts"`)) as Array<{
					monthStartDay: number;
				}>
			).map(({monthStartDay}) => monthStartDay);
		const constraintId = async () =>
			(
				(await runner.query(
					`SELECT oid::text AS "id" FROM pg_constraint WHERE conname = 'chk_accounts_month_start_day'`,
				)) as Array<{id: string}>
			)[0]?.id;
		const setStartDay = (day: number) =>
			runner.query(`UPDATE "accounts" SET "monthStartDay" = $2 WHERE "id" = $1`, [owner.id, day]);
		await runner.startTransaction();
		try {
			const fromEntities = await schema();
			expect(fromEntities).toHaveLength(2);
			const fingerprintOthers = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts', 'bank_connections', 'bank_accounts', 'bank_transactions'],
				['monthStartDay'],
			);
			const others = await fingerprintOthers();

			await migration!.down(runner);
			expect(await schema()).toEqual([]);
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await startDays()).toEqual([1]);
			expect(await fingerprintOthers()).toEqual(others);

			await setStartDay(31);
			await runner.query('SAVEPOINT out_of_range');
			await expect(setStartDay(32)).rejects.toThrow(/chk_accounts_month_start_day/);
			await runner.query('ROLLBACK TO SAVEPOINT out_of_range');

			const constraint = await constraintId();
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await constraintId()).toBe(constraint);
			expect((await startDays()).sort()).toEqual([1, 31]);

			await migration!.down(runner);
			expect(await schema()).toEqual([]);
			expect(await fingerprintOthers()).toEqual(others);
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await startDays()).toEqual([1]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
