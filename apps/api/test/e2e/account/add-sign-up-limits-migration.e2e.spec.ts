import {DataSource, QueryRunner} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'AddSignUpLimits20261202120000';
const TABLES = ['accounts', 'operator_settings', 'sign_up_days'];

/** Columns with their types, defaults and nullability, and the constraints, as the database describes them. */
async function schemaOf(runner: QueryRunner) {
	const columns = await runner.query(
		`SELECT table_name, column_name, data_type, character_maximum_length, column_default, is_nullable
		FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ANY($1)
		ORDER BY table_name, column_name`,
		[TABLES],
	);
	const constraints = await runner.query(
		`SELECT c.conrelid::regclass::text AS table_name, c.conname, pg_get_constraintdef(c.oid) AS definition
		FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
		WHERE n.nspname = current_schema() AND c.conrelid::regclass::text = ANY($1)
		ORDER BY 1, 2`,
		[TABLES],
	);
	return {columns, constraints};
}

describe('AddSignUpLimits migration', () => {
	it('builds the schema the entities describe, keeps existing accounts untagged, and runs again without change', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			const synchronized = await schemaOf(runner);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;

			await migration!.down(runner);
			expect(await runner.hasTable('operator_settings')).toBe(false);
			expect(await runner.hasTable('sign_up_days')).toBe(false);
			expect(await runner.hasColumn('accounts', 'signUpRef')).toBe(false);
			const before = await state(existing.id);

			await migration!.up(runner);
			expect(await schemaOf(runner)).toEqual(synchronized);
			expect(await runner.query('SELECT "id" FROM operator_settings')).toEqual([{id: 1}]);
			expect(await state(existing.id)).toEqual({...before, signUpRef: null, signUpReferrer: null});

			await migration!.up(runner);
			expect(await schemaOf(runner)).toEqual(synchronized);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
