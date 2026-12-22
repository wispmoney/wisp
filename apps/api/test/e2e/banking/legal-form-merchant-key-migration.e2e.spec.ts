import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, Repository} from 'typeorm';

import {RefreshBankTransactionMerchantKeysForDescriptionLegalForms20261219230000} from '@core/database/migrations/20261219230000-refresh-bank-transaction-merchant-keys-for-description-legal-forms';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {countWrites} from '../../utils/migration-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const descriptionOnly = (bookingDate: string, description: string, merchantKey: string) =>
	bookedRow(bookingDate, '-1.00', {description, counterpartyName: null, merchantKey});

describe('RefreshBankTransactionMerchantKeysForDescriptionLegalForms migration', () => {
	it('keys description-only rows without their legal form, keeps corrections and merchants, and writes nothing on a rerun', async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const transactions: Repository<BankTransaction> = app.get(getRepositoryToken(BankTransaction));
		const merchants: Repository<Merchant> = app.get(getRepositoryToken(Merchant));
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the current writer never stores the old merchant keys this migration refreshes.
		const fixtures = new BankingFixtures(app);
		const {owner, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const [shopDescription, shopCounterparty, cafe, fee, mixedCaseName, allCapsName] =
			await fixtures.createTransactions(bankAccount, [
				{
					...descriptionOnly('2026-01-06', 'Example Shop B.V.', 'EXPENSE:example shop b.v.'),
					category: 'GROCERIES',
					categorySource: 'MANUAL',
				},
				bookedRow('2026-01-07', '-7.50', {
					description: 'order 123',
					counterpartyName: 'Example Shop',
					merchantKey: 'EXPENSE:example shop',
				}),
				descriptionOnly('2026-01-08', 'Example Cafe S A', 'EXPENSE:example cafe s a'),
				descriptionOnly('2026-01-09', 'Account fee December', 'EXPENSE:account fee december'),
				descriptionOnly('2026-01-10', 'Maria S A', 'EXPENSE:maria s a'),
				descriptionOnly('2026-01-11', 'MARIA S A', 'EXPENSE:maria s a'),
			]);
		await merchants.save([
			{accountId: owner.id, key: 'example shop b.v.', status: 'IDENTIFIED', brand: 'Example Shop Legal'},
			{accountId: owner.id, key: 'example shop', status: 'IDENTIFIED', brand: 'Example Shop'},
			{
				accountId: owner.id,
				key: 'example cafe s a',
				status: 'IDENTIFIED',
				brand: 'Example Cafe',
				kind: 'BUSINESS',
			},
			{accountId: owner.id, key: 'maria s a', status: 'NONE', kind: 'PERSON'},
		]);
		await app
			.get<Repository<RecurringSnapshot>>(getRepositoryToken(RecurringSnapshot))
			.save({accountId: owner.id, inputVersion: 'v1', rulesVersion: 'v1', payload: {}});
		const unrelatedTables = await fingerprinterOverPreMigrationColumns(
			dataSource,
			['recurring_snapshots', 'recurring_series_hides', 'merchant_logos', 'correction_undos'],
			[],
		);
		const unrelatedBefore = await unrelatedTables();

		const run = async () => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await new RefreshBankTransactionMerchantKeysForDescriptionLegalForms20261219230000().up(queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		await run();
		const rerunner = dataSource.createQueryRunner();
		await rerunner.startTransaction();
		try {
			expect(
				await countWrites(rerunner, ['bank_transactions', 'merchants'], () =>
					new RefreshBankTransactionMerchantKeysForDescriptionLegalForms20261219230000().up(rerunner),
				),
			).toBe(0);
		} finally {
			await rerunner.rollbackTransaction();
			await rerunner.release();
		}
		expect(await unrelatedTables()).toEqual(unrelatedBefore);

		const rows = await transactions.find({
			select: {id: true, merchantKey: true, category: true, categorySource: true},
			where: {bankAccountId: bankAccount.id},
		});
		expect(new Map(rows.map(({id, ...row}) => [id, row]))).toEqual(
			new Map([
				[
					shopDescription.id,
					{merchantKey: 'EXPENSE:example shop', category: 'GROCERIES', categorySource: 'MANUAL'},
				],
				[shopCounterparty.id, expect.objectContaining({merchantKey: 'EXPENSE:example shop'})],
				[cafe.id, expect.objectContaining({merchantKey: 'EXPENSE:example cafe'})],
				[fee.id, expect.objectContaining({merchantKey: 'EXPENSE:account fee december'})],
				[mixedCaseName.id, expect.objectContaining({merchantKey: 'EXPENSE:maria'})],
				[allCapsName.id, expect.objectContaining({merchantKey: 'EXPENSE:maria s a'})],
			]),
		);
		expect(
			await merchants.find({
				where: {accountId: owner.id},
				select: {key: true, brand: true, kind: true},
				order: {key: 'ASC'},
			}),
		).toEqual([
			{key: 'example cafe', brand: 'Example Cafe', kind: 'BUSINESS'},
			{key: 'example shop', brand: 'Example Shop', kind: null},
			{key: 'example shop b.v.', brand: 'Example Shop Legal', kind: null},
			{key: 'maria s a', brand: null, kind: 'PERSON'},
		]);
	});
});
