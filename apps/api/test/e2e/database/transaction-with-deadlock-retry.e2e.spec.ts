import {DataSource} from 'typeorm';

import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';

import {getApp} from '../../setup/e2e.setup';

const DEADLOCK_DETECTED = '40P01';
const UNIQUE_VIOLATION = '23505';

describe('transactionWithDeadlockRetry', () => {
	it.each([
		{error: 'a deadlock', code: DEADLOCK_DETECTED, runs: 3},
		{error: 'any other database error', code: UNIQUE_VIOLATION, runs: 1},
	])('fails with $error after running the work $runs time(s)', async ({code, runs}) => {
		let ran = 0;

		await expect(
			transactionWithDeadlockRetry(getApp().get(DataSource), async (manager) => {
				ran += 1;
				await manager.query(`DO $$ BEGIN RAISE EXCEPTION 'refused' USING ERRCODE = '${code}'; END $$`);
			}),
		).rejects.toMatchObject({driverError: {code}});

		expect(ran).toBe(runs);
	});
});
