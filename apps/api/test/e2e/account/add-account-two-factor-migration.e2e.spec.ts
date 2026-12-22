import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';

const MIGRATION_NAME = 'AddAccountTwoFactor20261202160000';
const COLUMNS = ['twoFactorSecret', 'twoFactorBackupCodeHashes', 'twoFactorLastStep'];

describe('AddAccountTwoFactor migration', () => {
	it('starts every existing account with two-factor authentication off and keeps its other fields', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createOwner();

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			for (const column of COLUMNS) expect(await runner.hasColumn('accounts', column)).toBe(false);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;
			const before = await state(existing.id);

			await migration!.up(runner);
			await migration!.up(runner);

			const {twoFactorSecret, twoFactorBackupCodeHashes, twoFactorLastStep, ...rest} = await state(existing.id);
			expect({twoFactorSecret, twoFactorBackupCodeHashes, twoFactorLastStep}).toEqual({
				twoFactorSecret: null,
				twoFactorBackupCodeHashes: [],
				twoFactorLastStep: null,
			});
			expect(rest).toEqual(before);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
