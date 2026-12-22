import argon2 from 'argon2';
import {DataSource} from 'typeorm';

import {resetSingleStagingAccountPassword} from '../../../src/scripts/set-staging-password';
import {createDisposableDatabase, dropDisposableDatabase} from '../../utils/disposable-database';

const DATABASE = 'wisp_staging_password';
const PASSWORD = 'Synthetic-stage-passphrase-42';

type StoredAccount = {id: string; name: string; email: string; password: string};

describe('Staging account password reset', () => {
	let staging: DataSource;

	beforeEach(async () => {
		await staging?.destroy();
		staging = await createDisposableDatabase(DATABASE);
	});

	afterAll(async () => {
		await staging?.destroy();
		await dropDisposableDatabase(DATABASE);
	});

	const storeAccount = (label: string) =>
		staging.query(`INSERT INTO "accounts" ("name", "email", "password") VALUES ($1, $2, 'not-a-real-hash')`, [
			`Example ${label}`,
			`${label}@example.test`,
		]);

	const storedAccounts = () =>
		staging.query<StoredAccount[]>(`SELECT "id", "name", "email", "password" FROM "accounts" ORDER BY "email"`);

	it('gives the only account the new password and the generic staging identity', async () => {
		await storeAccount('owner');
		const [before] = await storedAccounts();

		await resetSingleStagingAccountPassword(staging, PASSWORD);

		const [after, ...others] = await storedAccounts();
		expect(others).toEqual([]);
		expect(after).toMatchObject({id: before.id, name: 'Verified Account', email: 'verified@test.com'});
		expect(await argon2.verify(after.password, PASSWORD)).toBe(true);
	});

	it.each([{accounts: []}, {accounts: ['first', 'second']}])(
		'refuses a database whose accounts are $accounts and changes nothing',
		async ({accounts}) => {
			for (const label of accounts) await storeAccount(label);
			const before = await storedAccounts();

			await expect(resetSingleStagingAccountPassword(staging, PASSWORD)).rejects.toThrow(
				'exactly one staging account',
			);

			expect(await storedAccounts()).toEqual(before);
		},
	);

	it('fails when the account is gone before its password is written', async () => {
		await storeAccount('owner');
		const removesAccountAfterRead = {
			query: async (sql: string, values?: unknown[]) => {
				const rows: unknown = await staging.query(sql, values);
				await staging.query(`DELETE FROM "accounts"`);
				return rows;
			},
		} as Pick<DataSource, 'query'>;

		await expect(resetSingleStagingAccountPassword(removesAccountAfterRead, PASSWORD)).rejects.toThrow(
			'password update did not affect exactly one staging account',
		);
	});
});
