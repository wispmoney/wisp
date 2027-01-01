import {DataSource, QueryRunner} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddDemoAccounts20261231100000';
const TABLES = ['accounts', 'operator_settings'];
const ADDED = ['demoLastUsedAt', 'demoOpen', 'demoLimit', 'demoFullSince'];

const DEMO = {
	demoLastUsedAt: '2027-05-19T12:00:00Z',
	email: null,
	password: null,
	notCounted: true,
	isOperator: false,
};
const REAL = {demoLastUsedAt: null, email: 'later@example.test', password: 'x', notCounted: false, isOperator: false};

describe('AddDemoAccounts migration', () => {
	let runner: QueryRunner;

	beforeEach(async () => {
		runner = getApp().get(DataSource).createQueryRunner();
		await runner.startTransaction();
	});

	afterEach(async () => {
		await runner.rollbackTransaction();
		await runner.release();
	});

	const migration = () =>
		getApp()
			.get(DataSource)
			.migrations.find(({name}) => name === MIGRATION_NAME)!;
	const read = async <Row>(sql: string, parameters: unknown[] = []) =>
		(await rawQuery<Row>(runner.manager, sql, parameters)).rows;
	const schema = () =>
		read<{is_nullable: string}>(
			`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
			WHERE table_name = ANY($1) AND column_name = ANY($2) ORDER BY 1, 2`,
			[TABLES, [...ADDED, 'email', 'password']],
		);
	const constraint = () =>
		read(`SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint WHERE conname = 'chk_accounts_demo'`);

	async function isStored(account: Record<string, unknown>): Promise<boolean> {
		await runner.query('SAVEPOINT account');
		try {
			await runner.query(
				`INSERT INTO "accounts" ("demoLastUsedAt", "email", "password", "notCounted", "isOperator")
				VALUES ($1, $2, $3, $4, $5)`,
				[account.demoLastUsedAt, account.email, account.password, account.notCounted, account.isOperator],
			);
			return true;
		} catch {
			return false;
		} finally {
			await runner.query('ROLLBACK TO SAVEPOINT account');
		}
	}

	it('closes the demo at first, changes no existing account, goes back, and runs again without a write', async () => {
		await createOwner();
		const fromEntities = await schema();
		const ruleFromEntities = await constraint();
		expect(ruleFromEntities).toHaveLength(1);
		const fingerprint = await fingerprinterOverPreMigrationColumns(runner, TABLES, ADDED);
		const before = await fingerprint();

		await migration().down(runner);
		expect(await constraint()).toEqual([]);
		expect((await schema()).map((column) => column.is_nullable)).toEqual(['NO', 'NO']);
		await migration().up(runner);
		await migration().up(runner);

		expect(await schema()).toEqual(fromEntities);
		expect(await constraint()).toEqual(ruleFromEntities);
		expect(await fingerprint()).toEqual(before);
		expect(await read('SELECT "demoOpen", "demoLimit" FROM operator_settings')).toEqual([
			{demoOpen: false, demoLimit: 2000},
		]);
	});

	it.each<[string, Record<string, unknown>, boolean]>([
		['a real account with an email and password', REAL, true],
		['a real account without an email', {...REAL, email: null}, false],
		['a real account without a password', {...REAL, password: null}, false],
		['a demo without either', DEMO, true],
		['a demo with an email', {...DEMO, email: 'demo@example.test'}, false],
		['a demo with a password', {...DEMO, password: 'x'}, false],
		['a demo that is counted', {...DEMO, notCounted: false}, false],
		['a demo that is the operator', {...DEMO, isOperator: true}, false],
	])('decides whether to store %s', async (_, account, stored) => {
		await migration().down(runner);
		await migration().up(runner);
		expect(await isStored(account)).toBe(stored);
	});
});
