import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, QueryRunner, Repository} from 'typeorm';

import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'AddAccountCounting20261202200000';
const TABLES = ['accounts', 'account_tallies'];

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

describe('AddAccountCounting migration', () => {
	it('builds the schema the entities describe, starts existing accounts counted, dates their first import, and runs again without change', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const existing = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const neverImported = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const files = await new BankingFixtures(app).createConnection({id: existing.id}, {provider: 'file'});
		const imports = app.get<Repository<BankImport>>(getRepositoryToken(BankImport));
		// 23:30 UTC on 2 March is 3 March in Amsterdam.
		for (const [index, createdAt] of ['2026-03-05T10:00:00.000Z', '2026-03-02T23:30:00.000Z'].entries()) {
			await imports.save({
				accountId: existing.id,
				bankConnectionId: files.id,
				fileHash: String(index).repeat(64),
				format: 'camt053',
				filesCount: 1,
				rowsParsed: 1,
				rowsAdded: 1,
				rowsAlreadyPresent: 0,
				bankAccountIds: [],
				createdBankAccountIds: [],
				createdAt: new Date(createdAt),
				undoneAt: new Date('2026-03-06T10:00:00.000Z'),
			});
		}

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			const synchronized = await schemaOf(runner);
			const state = async (id: string): Promise<Record<string, unknown>> =>
				(await runner.query('SELECT to_jsonb(a) AS state FROM accounts a WHERE a."id" = $1', [id]))[0].state;

			await migration!.down(runner);
			expect(await runner.hasTable('account_tallies')).toBe(false);
			expect(await runner.hasColumn('accounts', 'isOperator')).toBe(false);
			const before = await state(existing.id);
			const neverImportedBefore = await state(neverImported.id);

			await migration!.up(runner);
			expect(await schemaOf(runner)).toEqual(synchronized);
			expect(await state(existing.id)).toEqual({
				...before,
				isOperator: false,
				notCounted: false,
				lastVisitOn: null,
				firstImportOn: '2026-03-03',
			});
			expect(await state(neverImported.id)).toEqual({
				...neverImportedBefore,
				isOperator: false,
				notCounted: false,
				lastVisitOn: null,
				firstImportOn: null,
			});

			await migration!.up(runner);
			expect(await schemaOf(runner)).toEqual(synchronized);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
