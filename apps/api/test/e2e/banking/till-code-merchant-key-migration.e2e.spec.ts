import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, Repository} from 'typeorm';

import {RefreshBankTransactionMerchantKeysForTillCodes20261222153000} from '@core/database/migrations/20261222153000-refresh-bank-transaction-merchant-keys-for-till-codes';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankAccountJoinUndoRow} from '@modules/banking/join-undo/bank-account-join-undo-row.entity';
import {BankAccountJoinUndo} from '@modules/banking/join-undo/bank-account-join-undo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {rerunAndCountWrites} from '../../utils/migration-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const payment = (transactionType: 'CARD_PAYMENT' | 'TRANSFER', name: string) =>
	bookedRow('2026-01-06', '-1.00', {
		transactionType,
		description: name,
		counterpartyName: name,
		merchantKey: `EXPENSE:${name.toLowerCase()}`,
	});
const card = (name: string) => payment('CARD_PAYMENT', name);

describe('RefreshBankTransactionMerchantKeysForTillCodes migration', () => {
	it("keys card payments without their till code, keeps the shop's identified merchant and writes nothing on a rerun", async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const transactions: Repository<BankTransaction> = app.get(getRepositoryToken(BankTransaction));
		const merchants: Repository<Merchant> = app.get(getRepositoryToken(Merchant));
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the current writer never stores the old merchant keys this migration refreshes.
		const fixtures = new BankingFixtures(app);
		const {owner, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {owner: otherOwner} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const rows = await fixtures.createTransactions(bankAccount, [
			{
				...card('Example Market 0018 C21'),
				category: 'GROCERIES',
				categorySource: 'MANUAL',
				categoryStatus: 'COMPLETED',
				categoryInputHash: 'stored-hash',
			},
			card('Example Market 0018 C46'),
			card('Example Market 0018 C4'),
			card('Example Bakery C1'),
			card('Example Bakery'),
			card('Example Kiosk C5'),
			payment('TRANSFER', 'Example Kiosk C5'),
			card('Example Clinic R10'),
		]);
		const [chosen] = rows;
		const merchant = (key: string, status: Merchant['status'], brand: string | null = null) => ({
			accountId: owner.id,
			key,
			status,
			brand,
		});
		await merchants.save([
			merchant('example market 0018 c21', 'NONE'),
			merchant('example market 0018 c46', 'IDENTIFIED', 'Example Market'),
			merchant('example market 0018 c4', 'PENDING'),
			merchant('example bakery c1', 'IDENTIFIED', 'Example Bakery Till'),
			merchant('example bakery', 'IDENTIFIED', 'Example Bakery'),
			merchant('example kiosk c5', 'IDENTIFIED', 'Example Kiosk'),
			{...merchant('example market 0018 c46', 'IDENTIFIED', 'Example Other'), accountId: otherOwner.id},
		]);
		const undo = await app.get<Repository<BankAccountJoinUndo>>(getRepositoryToken(BankAccountJoinUndo)).save({
			accountId: owner.id,
			importedBankAccountId: bankAccount.id,
			syncedBankAccountId: bankAccount.id,
		});
		const undoRows: Repository<BankAccountJoinUndoRow> = app.get(getRepositoryToken(BankAccountJoinUndoRow));
		const copyOf = ({id, description, counterpartyName, transactionType, merchantKey}: BankTransaction) => ({
			undoId: undo.id,
			transactionId: id,
			before: {
				id,
				description,
				counterpartyName,
				transactionType,
				merchantKey,
				creditDebitIndicator: 'DBIT',
				note: 'kept',
			},
			tagIds: [],
		});
		await undoRows.save([copyOf(chosen), copyOf(rows[7])]);
		await app
			.get<Repository<RecurringSnapshot>>(getRepositoryToken(RecurringSnapshot))
			.save({accountId: owner.id, inputVersion: 'v1', rulesVersion: 'v1', payload: {}});
		const unrelatedTables = await fingerprinterOverPreMigrationColumns(
			dataSource,
			['recurring_snapshots', 'recurring_series_hides', 'merchant_logos', 'correction_undos'],
			[],
		);
		const unrelatedBefore = await unrelatedTables();
		const migration = new RefreshBankTransactionMerchantKeysForTillCodes20261222153000();

		const queryRunner = dataSource.createQueryRunner();
		try {
			await migration.up(queryRunner);
		} finally {
			await queryRunner.release();
		}
		expect(await rerunAndCountWrites(dataSource, ['bank_transactions', 'merchants'], migration)).toBe(0);
		expect(await unrelatedTables()).toEqual(unrelatedBefore);

		const stored = new Map(
			(await transactions.findBy({bankAccountId: bankAccount.id})).map((row) => [row.id, row] as const),
		);
		expect(rows.map(({id}) => stored.get(id)?.merchantKey)).toEqual([
			'EXPENSE:example market 0018',
			'EXPENSE:example market 0018',
			'EXPENSE:example market 0018',
			'EXPENSE:example bakery',
			'EXPENSE:example bakery',
			'EXPENSE:example kiosk',
			'EXPENSE:example kiosk c5',
			'EXPENSE:example clinic r10',
		]);
		expect(stored.get(chosen.id)).toMatchObject({
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
			categoryInputHash: 'stored-hash',
		});
		const brands = async (accountId: string) =>
			Object.fromEntries((await merchants.findBy({accountId})).map(({key, brand}) => [key, brand]));
		expect(await brands(owner.id)).toEqual({
			'example market 0018': 'Example Market',
			'example market 0018 c21': null,
			'example market 0018 c4': null,
			'example bakery': 'Example Bakery',
			'example bakery c1': 'Example Bakery Till',
			'example kiosk c5': 'Example Kiosk',
		});
		expect(await brands(otherOwner.id)).toEqual({'example market 0018 c46': 'Example Other'});
		const copies = new Map(
			(await undoRows.findBy({undoId: undo.id})).map(({transactionId, before}) => [transactionId, before]),
		);
		expect(copies.get(chosen.id)).toEqual({
			...copyOf(chosen).before,
			merchantKey: 'EXPENSE:example market 0018',
		});
		expect(copies.get(rows[7].id)).toEqual(copyOf(rows[7]).before);
	});
});
