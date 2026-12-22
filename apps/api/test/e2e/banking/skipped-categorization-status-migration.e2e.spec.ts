import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, Repository} from 'typeorm';

import {StoreSkippedCategorizationStatus20261207090000} from '@core/database/migrations/20261207090000-store-skipped-categorization-status';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {countWrites} from '../../utils/migration-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

describe('StoreSkippedCategorizationStatus migration', () => {
	it('stores rows skipped with AI categorization off as SKIPPED, leaves real failures and other data alone, writes nothing on a rerun, and reverts', async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const transactions: Repository<BankTransaction> = app.get(getRepositoryToken(BankTransaction));
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route can't store the job's error text this migration reads.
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
		const before = await rows();
		const fingerprints = await fingerprinterOverPreMigrationColumns(
			dataSource,
			['accounts', 'bank_accounts', 'bank_connections', 'bank_history_changes', 'bank_transactions'],
			['categoryStatus', 'categoryLastError'],
		);
		const untouched = await fingerprints();

		await run('up');
		const migrated = [
			{category: null, categoryStatus: 'SKIPPED', categoryLastError: null},
			{category: 'TRANSPORTATION', categoryStatus: 'SKIPPED', categoryLastError: null},
			{category: null, categoryStatus: 'FAILED', categoryLastError: 'Provider timeout'},
		];
		expect(await rows()).toEqual(migrated);
		expect(await fingerprints()).toEqual(untouched);
		const rerunner = dataSource.createQueryRunner();
		await rerunner.startTransaction();
		try {
			expect(
				await countWrites(rerunner, ['bank_transactions'], () =>
					new StoreSkippedCategorizationStatus20261207090000().up(rerunner),
				),
			).toBe(0);
		} finally {
			await rerunner.rollbackTransaction();
			await rerunner.release();
		}

		await run('down');
		expect(await rows()).toEqual(before);
		await run('up');
		expect(await rows()).toEqual(migrated);
	});
});
