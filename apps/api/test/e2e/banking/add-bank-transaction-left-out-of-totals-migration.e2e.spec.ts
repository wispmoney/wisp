import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {countWrites} from '../../utils/migration-utils';
import {createOwner} from '../../utils/owner';

const MIGRATION_NAME = 'AddBankTransactionLeftOutOfTotals20261127090000';

describe('AddBankTransactionLeftOutOfTotals migration', () => {
	it('counts every existing row in totals, notes no history change, and takes the owner’s choice', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const owner = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								{bookingDate: '2026-08-12', amount: '-50.00'},
								{bookingDate: '2026-08-25', amount: '2000.00', category: 'INCOME'},
							],
						},
					],
				},
			],
		});
		const [shopId, salaryId] = owner.bankData[0].bankAccounts[0].transactionIds;

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('bank_transactions', 'leftOutOfTotals')).toBe(false);
			const rows = () => runner.query('SELECT to_jsonb(t) AS state FROM bank_transactions t ORDER BY id');
			const before = await rows();
			const changes = () =>
				runner.query(
					`SELECT COALESCE(SUM("weight"), 0)::int AS "weight" FROM "bank_history_changes" WHERE "accountId" = $1`,
					[owner.id],
				);
			const changesBefore = await changes();

			await migration!.up(runner);

			const flags = async () =>
				Object.fromEntries(
					(
						(await runner.query(
							`SELECT "id", "leftOutOfTotals" FROM "bank_transactions" WHERE "id" = ANY($1)`,
							[[shopId, salaryId]],
						)) as Array<{id: string; leftOutOfTotals: boolean}>
					).map(({id, leftOutOfTotals}) => [id, leftOutOfTotals]),
				);
			expect(await flags()).toEqual({[shopId]: false, [salaryId]: false});
			const withoutFlag = (states: Array<{state: Record<string, unknown>}>) =>
				states.map(({state: {leftOutOfTotals: _flag, ...rest}}) => rest);
			expect(withoutFlag(await rows())).toEqual(withoutFlag(before));
			expect(await changes()).toEqual(changesBefore);

			await runner.query(`UPDATE "bank_transactions" SET "leftOutOfTotals" = true WHERE "id" = $1`, [shopId]);
			expect(await flags()).toEqual({[shopId]: true, [salaryId]: false});

			await migration!.down(runner);
			expect(await runner.hasColumn('bank_transactions', 'leftOutOfTotals')).toBe(false);
			await migration!.up(runner);
			expect(await flags()).toEqual({[shopId]: false, [salaryId]: false});

			const second = await countWrites(runner, ['bank_transactions'], () => migration!.up(runner));
			expect(second).toBe(0);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
