import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, Repository} from 'typeorm';

import {StoreSkippedCategorizationStatus20261207090000} from '@core/database/migrations/20261207090000-store-skipped-categorization-status';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

describe('StoreSkippedCategorizationStatus migration', () => {
	it('stores rows skipped with AI categorization off as SKIPPED, leaves real failures and other data alone, writes nothing on a rerun, and reverts', async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const transactions: Repository<BankTransaction> = app.get(getRepositoryToken(BankTransaction));
		const fixtures = new BankingFixtures(app);
		const {bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const [skipped, keptCategory, failed] = await fixtures.createTransactions(bankAccount, [
			{
				...bookedRow('2026-10-05', '-12.40'),
				category: null,
				categoryStatus: 'FAILED',
				categoryLastError: 'ai_categorization_off',
			},
			{
				...bookedRow('2026-10-06', '-30.00'),
				category: 'TRANSPORTATION',
				categorySource: 'AI',
				categoryStatus: 'FAILED',
				categoryLastError: 'ai_categorization_off',
			},
			{
				...bookedRow('2026-10-07', '-8.10'),
				category: null,
				categoryStatus: 'FAILED',
				categoryLastError: 'Provider timeout',
			},
		]);

		const run = async (direction: 'up' | 'down') => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await new StoreSkippedCategorizationStatus20261207090000()[direction](queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		const rows = async () =>
			Promise.all(
				[skipped, keptCategory, failed].map(async ({id}) => {
					const {category, categoryStatus, categoryLastError} = await transactions.findOneByOrFail({id});
					return {category, categoryStatus, categoryLastError};
				}),
			);
		// xmin changes on every write to a row, so an unchanged xmin proves a rerun left the rows alone.
		const rowVersions = () =>
			dataSource.query(`SELECT "id", xmin::text FROM "bank_transactions" ORDER BY "id"`) as Promise<unknown[]>;
		const before = await rows();
		const untouched = await fingerprints(dataSource);

		await run('up');
		const migrated = [
			{category: null, categoryStatus: 'SKIPPED', categoryLastError: null},
			{category: 'TRANSPORTATION', categoryStatus: 'SKIPPED', categoryLastError: null},
			{category: null, categoryStatus: 'FAILED', categoryLastError: 'Provider timeout'},
		];
		expect(await rows()).toEqual(migrated);
		expect(await fingerprints(dataSource)).toEqual(untouched);
		const versions = await rowVersions();
		await run('up');
		expect(await rowVersions()).toEqual(versions);

		await run('down');
		expect(await rows()).toEqual(before);
		await run('up');
		expect(await rows()).toEqual(migrated);
	});
});

/** Row count and an md5 over the data the migration must not change: other tables, and the rows' other columns. */
async function fingerprints(dataSource: DataSource) {
	const result: Record<string, unknown> = {};
	for (const table of [
		'accounts',
		'bank_accounts',
		'bank_connections',
		'bank_history_changes',
		'bank_transactions',
	]) {
		const columns = (
			(await dataSource.query(
				`SELECT column_name FROM information_schema.columns
				WHERE table_name = $1 AND column_name NOT IN ('categoryStatus', 'categoryLastError') ORDER BY column_name`,
				[table],
			)) as Array<{column_name: string}>
		).map(({column_name}) => `"${column_name}"`);
		result[table] = await dataSource.query(
			`SELECT count(*)::int AS "rows", md5(coalesce(string_agg(row_text, '|' ORDER BY row_text), '')) AS "hash"
			FROM (SELECT ROW(${columns.join(', ')})::text AS row_text FROM "${table}") rows`,
		);
	}
	return result;
}
