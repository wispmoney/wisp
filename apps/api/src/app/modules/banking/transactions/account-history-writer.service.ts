import {Injectable, Logger} from '@nestjs/common';
import {DataSource, EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {safeErrorName} from '@core/errors/safe-error-name';
import {WispError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';

import {clearStaleConvertedAmounts, copySameCurrencyAmounts} from '../amount-conversion/converted-amounts';
import {lockReportingCurrencyForAmountWrites} from '../amount-conversion/reporting-currency';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {accountBank} from '../bank-identity';
import {BankTransaction} from '../bank-transaction.entity';
import {normalizeBankCode, selectPreferredBalance, toDateOnly, truncate} from '../banking.utils';
import {FileAccountBalance, FileAccountBalanceService} from '../connections/file-account-balance.service';
import {lockExistingFileConnection, lockFileConnection} from '../connections/file-connection';
import type {DerivedDataChange} from '../derived-data-refresh.service';
import {AccountHistoryWriteBusyError} from '../errors/account-history-write-busy.error';
import {bankAccountNotFound} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from '../sync/bank-account-balance.entity';
import {BankSyncRun} from '../sync/bank-sync-run.entity';
import {BankingConnectionLock, BankingConnectionLockService} from '../sync/banking-connection-lock.service';
import type {
	EnableBankingBalance,
	EnableBankingTransaction,
	EnableBankingTransactionFetchOptions,
} from '../sync/enable-banking.types';
import {readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {
	FinalSyncDays,
	extendSyncCoverage,
	finalSyncDays,
	isFinalSyncDay,
	recordsSyncCoverage,
} from '../sync/sync-coverage';
import {
	BankTransactionInput,
	BankTransactionPersistenceService,
	ImportedTransactionsTarget,
} from './bank-transaction-persistence.service';
import {ImportedRowRecordsRegistry} from './imported-row-records';

const SYNC_LEASE_WAIT_MS = 10_000;
const FILE_CONNECTION_LOCKS = {create: lockFileConnection, existing: lockExistingFileConnection};

export type AccountHistoryWriteLocks = {
	syncedConnectionIds?: readonly BankConnection['id'][];
	heldLeases?: readonly BankingConnectionLock[];
	fileConnection?: 'create' | 'existing';
};

export type AccountHistoryWrite = {
	ownerId: Account['id'];
	manager: EntityManager;
	fileConnection: BankConnection | null;
};

type BankFetch = {
	bankAccount: BankAccount;
	connection: Pick<BankConnection, 'provider' | 'aspspName'>;
	transactions: readonly EnableBankingTransaction[];
	fetchOptions: EnableBankingTransactionFetchOptions;
	succeeded: boolean;
	complete: boolean;
	fetchedThrough: string;
};

export type BalancesFetch = {
	bankAccount: Pick<BankAccount, 'id'>;
	runId: BankSyncRun['id'];
	balances: readonly EnableBankingBalance[];
	observedAt: Date;
};

export type RecordedBankFetch = {
	transactionsAdded: number;
	change: Extract<DerivedDataChange, {kind: 'sync-write'}>;
};

type FileRowsTarget = {
	account: BankAccount;
	connection: Pick<BankConnection, 'provider' | 'aspspName'>;
	importId: ImportedTransactionsTarget['importId'];
};

type OnFinalSyncDays = 'drop' | 'add';

type FileRowsWrite = {
	finalDays: FinalSyncDays | null;
	insert: (
		transactions: readonly BankTransactionInput[],
		numbering: Pick<ImportedTransactionsTarget, 'statementNumbering'>,
	) => Promise<string[]>;
};

type AddedFileRows<T> = {
	result: T;
	balance: FileAccountBalance | null;
	change: Extract<DerivedDataChange, {kind: 'file-write'}>;
};

@Injectable()
export class AccountHistoryWriterService {
	private readonly logger = new Logger(AccountHistoryWriterService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly connectionLockService: BankingConnectionLockService,
		private readonly persistence: BankTransactionPersistenceService,
		private readonly fileAccountBalanceService: FileAccountBalanceService,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	async write<T>(
		ownerId: Account['id'],
		{syncedConnectionIds = [], heldLeases = [], fileConnection}: AccountHistoryWriteLocks,
		work: (write: AccountHistoryWrite) => Promise<T>,
	): Promise<T> {
		const leases = await this.takeLeases(syncedConnectionIds);
		try {
			return await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
				await lockReportingCurrencyForAmountWrites(manager, ownerId);
				const locked = fileConnection ? await FILE_CONNECTION_LOCKS[fileConnection](manager, ownerId) : null;
				const result = await work({ownerId, manager, fileConnection: locked});
				for (const lease of [...heldLeases, ...leases]) lease.assertHealthy();
				return result;
			});
		} finally {
			await this.releaseLeases(leases);
		}
	}

	async recordBankFetch({ownerId, manager}: AccountHistoryWrite, fetch: BankFetch): Promise<RecordedBankFetch> {
		const {bankAccount, connection} = fetch;
		await lockOwnedAccount(manager, ownerId, bankAccount.id);
		const transactions = manager.getRepository(BankTransaction);
		const {syncCoveredFrom, syncCoveredThrough} = bankAccount;
		const storedCoverage =
			syncCoveredFrom && syncCoveredThrough ? {from: syncCoveredFrom, through: syncCoveredThrough} : null;
		const recordsCoverage = recordsSyncCoverage(connection.provider);
		const coverage =
			fetch.complete && recordsCoverage
				? extendSyncCoverage(storedCoverage, {
						options: fetch.fetchOptions,
						transactions: fetch.transactions,
						fetchedOn: fetch.fetchedThrough,
					})
				: storedCoverage;

		let transactionsAdded = 0;
		let writtenIds: string[] = [];
		let takenOverImportedIds: string[] = [];
		const formerCounterpartIds: string[] = [];
		if (fetch.transactions.length > 0) {
			const persisted = await this.persistence.persistTransactions(
				transactions,
				ownerId,
				bankAccount,
				fetch.transactions,
				connection.aspspName,
				recordsCoverage ? coverage : null,
			);
			await clearStaleConvertedAmounts(manager, ownerId, bankAccount.id, persisted.previousRows);
			await copySameCurrencyAmounts(manager, ownerId, bankAccount.id);
			transactionsAdded = persisted.transactionsAdded;
			writtenIds = persisted.persistedTransactionIds;
			takenOverImportedIds = persisted.takenOverImportedIds;
		}

		if (fetch.complete) {
			formerCounterpartIds.push(
				...(await this.persistence.removeUnreturnedPendingTransactions(
					transactions,
					ownerId,
					bankAccount.id,
					writtenIds,
					fetch.fetchOptions.dateFrom ?? null,
				)),
			);
			if (recordsCoverage && coverage) {
				await updateOwnedAccount(manager, ownerId, bankAccount.id, {
					syncCoveredFrom: coverage.from,
					syncCoveredThrough: coverage.through,
				});
				const finalDays = await this.findFinalSyncDays(manager, ownerId, {
					id: bankAccount.id,
					syncCoveredFrom: coverage.from,
					syncCoveredThrough: coverage.through,
					bankConnection: connection,
				});
				if (finalDays) {
					const swept = await this.persistence.sweepImportedRows(
						transactions,
						ownerId,
						bankAccount,
						finalDays,
						connection.aspspName,
						takenOverImportedIds,
					);
					formerCounterpartIds.push(...swept.recomputeIds);
				}
			}
		}

		if (fetch.succeeded) {
			await updateOwnedAccount(manager, ownerId, bankAccount.id, {
				transactionsFetchedThrough: fetch.fetchedThrough,
			});
		}

		return {
			transactionsAdded,
			change: {kind: 'sync-write', writtenIds, formerCounterpartIds: [...new Set(formerCounterpartIds)]},
		};
	}

	async recordBalances({ownerId, manager}: AccountHistoryWrite, fetch: BalancesFetch): Promise<void> {
		const {bankAccount, runId, balances, observedAt} = fetch;
		const preferred = selectPreferredBalance([...balances]);
		if (!preferred) return;
		await lockOwnedAccount(manager, ownerId, bankAccount.id);
		await manager.getRepository(BankAccountBalance).insert(
			balances.map((balance) => ({
				bankAccountId: bankAccount.id,
				bankSyncRunId: runId,
				name: truncate(balance.name, 255),
				balanceType: truncate(balance.balanceType, 32) ?? 'UNKNOWN',
				amount: balance.amount,
				currency: normalizeBankCode(balance.currency),
				lastChangeDateTime: toDateTime(balance.lastChangeDateTime),
				referenceDate: toDateOnly(balance.referenceDate),
				lastCommittedTransaction: truncate(balance.lastCommittedTransaction, 255),
				observedAt,
			})),
		);
		await manager.getRepository(BankAccount).update(
			{id: bankAccount.id},
			{
				currentBalanceAmount: preferred.amount,
				currentBalanceType: truncate(preferred.balanceType, 32),
				balanceUpdatedAt: toDateTime(preferred.lastChangeDateTime) ?? observedAt,
			},
		);
	}

	async addFileRows<T>(
		{ownerId, manager}: AccountHistoryWrite,
		{account, connection, importId}: FileRowsTarget,
		work: (rows: FileRowsWrite) => Promise<T>,
		{onFinalDays = 'drop'}: {onFinalDays?: OnFinalSyncDays} = {},
	): Promise<AddedFileRows<T>> {
		const transactions = manager.getRepository(BankTransaction);
		const writtenIds: string[] = [];
		await lockOwnedAccount(manager, ownerId, account.id);
		await this.importedRowRecords.records.refuseUnownedImport(manager, ownerId, importId);
		const finalDays = await this.findFinalSyncDays(manager, ownerId, {...account, bankConnection: connection});
		const result = await work({
			finalDays,
			insert: async (given, {statementNumbering}) => {
				const rows =
					onFinalDays === 'add' ? given : given.filter((row) => !isFinalSyncDay(fileRowDay(row), finalDays));
				if (rows.length === 0) return [];
				const {insertedTransactionIds} = await this.persistence.insertImportedTransactions(
					transactions,
					ownerId,
					account,
					rows,
					accountBank({...account, bankConnection: connection}),
					{importId, statementNumbering},
				);
				await copySameCurrencyAmounts(manager, ownerId, account.id, insertedTransactionIds);
				writtenIds.push(...insertedTransactionIds);
				return insertedTransactionIds;
			},
		});
		const balance = await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
		return {result, balance, change: {kind: 'file-write', writtenIds}};
	}

	async joinAccounts(
		{ownerId, manager}: AccountHistoryWrite,
		{
			imported,
			synced,
			connection,
		}: {
			imported: BankAccount;
			synced: BankAccount;
			connection: Pick<BankConnection, 'id' | 'provider' | 'aspspName'>;
		},
	): Promise<void> {
		await lockOwnedAccount(manager, ownerId, imported.id, 'FOR UPDATE');
		await lockOwnedAccount(manager, ownerId, synced.id);
		const records = this.importedRowRecords.records;
		await records.lockImports(manager, ownerId, await records.findImportsOfAccount(manager, ownerId, imported.id));

		const transactions = manager.getRepository(BankTransaction);
		const coverage =
			recordsSyncCoverage(connection.provider) && synced.syncCoveredFrom && synced.syncCoveredThrough
				? {from: synced.syncCoveredFrom, through: synced.syncCoveredThrough}
				: null;
		await this.persistence.joinImportedRows(
			transactions,
			ownerId,
			imported,
			synced,
			connection.aspspName,
			coverage,
		);
		const kept = readRemovedBankPeriods(imported.removedBankPeriods);
		if (kept.length > 0)
			await updateOwnedAccount(manager, ownerId, synced.id, {
				removedBankPeriods: [...readRemovedBankPeriods(synced.removedBankPeriods), ...kept],
			});
		await records.moveAccount(manager, ownerId, imported.id, {
			bankAccountId: synced.id,
			connectionId: connection.id,
		});
		const finalDays = await this.findFinalSyncDays(manager, ownerId, {...synced, bankConnection: connection});
		if (finalDays) {
			await this.persistence.sweepImportedRows(
				transactions,
				ownerId,
				synced,
				finalDays,
				connection.aspspName,
				[],
			);
		}
		await manager
			.createQueryBuilder()
			.delete()
			.from(BankAccount)
			.where('"id" = :id', {id: imported.id})
			.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
			.execute();
	}

	async findFinalSyncDays(
		manager: EntityManager,
		ownerId: Account['id'],
		account: Pick<BankAccount, 'id' | 'syncCoveredFrom' | 'syncCoveredThrough'> & {
			bankConnection: Pick<BankConnection, 'provider'>;
		},
	): Promise<FinalSyncDays | null> {
		if (!account.syncCoveredFrom || !account.syncCoveredThrough) return null;
		const pendingStarts = await this.persistence.findPendingTransactionStarts(
			manager.getRepository(BankTransaction),
			ownerId,
			[account.id],
		);
		return finalSyncDays({
			provider: account.bankConnection.provider,
			syncCoveredFrom: account.syncCoveredFrom,
			syncCoveredThrough: account.syncCoveredThrough,
			oldestPendingDay: pendingStarts.get(account.id) ?? null,
		});
	}

	private async takeLeases(connectionIds: readonly string[]): Promise<BankingConnectionLock[]> {
		const leases: BankingConnectionLock[] = [];
		try {
			for (const connectionId of [...new Set(connectionIds)].sort()) {
				leases.push(await this.connectionLockService.acquire(connectionId, {waitForMs: SYNC_LEASE_WAIT_MS}));
			}
		} catch (error) {
			await this.releaseLeases(leases);
			if (error instanceof WispError && error.code === 'sync_running') throw new AccountHistoryWriteBusyError();
			throw error;
		}
		return leases;
	}

	private async releaseLeases(leases: readonly BankingConnectionLock[]): Promise<void> {
		for (const lease of leases) {
			lease.stop();
			try {
				await lease.release();
			} catch (error) {
				this.logger.warn(`Account history lease release failed: ${safeErrorName(error)}`);
			}
		}
	}
}

function toDateTime(value: string | undefined): Date | null {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function fileRowDay(row: BankTransactionInput): string | null {
	return (row.bookingDateFilled ? null : row.bookingDate) ?? row.valueDate ?? null;
}

async function lockOwnedAccount(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	lock: 'FOR UPDATE' | 'FOR KEY SHARE' = 'FOR KEY SHARE',
): Promise<void> {
	const {rows} = await rawQuery<{id: string}>(
		manager,
		`SELECT "id" FROM "bank_accounts" WHERE "id" = $1 AND ${ownedBankAccountSql('$2', '"id"')} ${lock}`,
		[bankAccountId, ownerId],
	);
	if (rows.length === 0) throw bankAccountNotFound();
}

async function updateOwnedAccount(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	values: Partial<
		Pick<
			BankAccount,
			'removedBankPeriods' | 'syncCoveredFrom' | 'syncCoveredThrough' | 'transactionsFetchedThrough'
		>
	>,
): Promise<void> {
	await manager
		.createQueryBuilder()
		.update(BankAccount)
		.set(values)
		.where('"id" = :id', {id: bankAccountId})
		.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
		.execute();
}
