import {Injectable} from '@nestjs/common';
import type {BankImportSummary, ResolveBankImportDoubtfulRowRequest} from '@wisp/contracts';
import {BANK_IMPORT_NEVER_SENT_KINDS} from '@wisp/contracts';
import {DataSource, EntityManager, In, Not} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {accountBank, transactionBank} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {isManualCategorySource} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {FileAccountBalanceService} from '@modules/banking/connections/file-account-balance.service';
import {lockOwnerCorrections} from '@modules/banking/corrections/correction-records';
import {DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import {
	AccountHistoryWrite,
	AccountHistoryWriteLocks,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';
import {
	BankTransactionPersistenceService,
	findTagIds,
} from '@modules/banking/transactions/bank-transaction-persistence.service';

import {BankImportRefusalError} from '../bank-import-refusal.error';
import {importRequestError} from '../bank-import-request.error';
import {BankImportDoubtfulRow, BankImportRowKind} from './bank-import-doubtful-row.entity';
import {BankImport} from './bank-import.entity';
import {findCandidateIds} from './doubtful-candidates';
import {findRemovedWithImports, summarizeImports} from './import-summary';
import {writeImport} from './import-write';
import {ownedImportSql} from './owned-import-sql';
import {findOwnedAccounts, findOwnedImport, isFileAccount} from './owned-records';
import {toTransactionInput} from './row-conversion';
import {importNumbering} from './statement-numbering';

type OpenedImport = {
	record: BankImport;
	accounts: ReadonlyMap<BankAccount['id'], BankAccount>;
	write: AccountHistoryWrite;
};

type OpenedRows = {ids: readonly BankImportDoubtfulRow['id'][]; kinds: readonly BankImportRowKind[]};

type Opening = {
	rows: OpenedRows | 'all';
	withoutReadFileConnection: 'row_not_found' | 'continue';
};

@Injectable()
export class ExistingImportActionsService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly persistence: BankTransactionPersistenceService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly fileAccountBalanceService: FileAccountBalanceService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
	) {}

	async remove(ownerId: Account['id'], importId: BankImport['id']): Promise<void> {
		await this.open(
			ownerId,
			importId,
			{rows: 'all', withoutReadFileConnection: 'continue'},
			async ({record, accounts, write: {manager, fileConnection}}) => {
				const removedWith = await findRemovedWithImports(manager, ownerId, [record.id]);
				const removedAccountIds = [...(removedWith.get(record.id) ?? [])];
				await manager
					.createQueryBuilder()
					.delete()
					.from(BankTransaction)
					.where('"importId" = :importId', {importId: record.id})
					.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
					.execute();
				await manager.getRepository(BankImport).delete({id: record.id, accountId: ownerId});
				if (!fileConnection) return;
				await manager
					.createQueryBuilder()
					.delete()
					.from(BankAccount)
					.where({id: In(removedAccountIds)})
					.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
					.execute();
				for (const account of accounts.values()) {
					if (account.bankConnection.id !== fileConnection.id) continue;
					await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
				}
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: []});
	}

	async resolveDoubtfulRow(
		ownerId: Account['id'],
		importId: BankImport['id'],
		rowId: BankImportDoubtfulRow['id'],
		request: ResolveBankImportDoubtfulRowRequest,
	): Promise<BankImportSummary> {
		const resolved = await this.open(
			ownerId,
			importId,
			{rows: {ids: [rowId], kinds: ['doubtful']}, withoutReadFileConnection: 'row_not_found'},
			async ({record, accounts, write}) => {
				const {manager} = write;
				const [account] = accounts.values();
				const rows = manager.getRepository(BankImportDoubtfulRow);
				const current = await rows.findOne({
					where: {id: rowId, importId: record.id},
					lock: {mode: 'pessimistic_write'},
				});
				if (!current) throw importRequestError(404, 'row_not_found');
				if (current.resolution) throw importRequestError(409, 'row_answered');

				let resolvedTransactionId: string;
				const insertedTransactionIds: string[] = [];
				if (current.importedTransactionId) {
					await this.resolveImportedRowQuestion(manager, ownerId, record, current, request);
					await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
					return {record, insertedTransactionIds};
				}
				if (request.decision === 'duplicate') {
					const transactionId = request.transactionId;
					const candidateIds = (await findCandidateIds(manager, ownerId, [current])).get(current.id)!;
					const candidate =
						transactionId && candidateIds.includes(transactionId)
							? await manager.getRepository(BankTransaction).findOne({
									select: {id: true},
									where: {
										id: transactionId,
										bankAccountId: current.bankAccountId,
										bankAccount: {bankConnection: {accountId: ownerId}},
									},
								})
							: null;
					if (!candidate) throw importRequestError(400, 'not_a_candidate');
					resolvedTransactionId = candidate.id;
					record.rowsAlreadyPresent += 1;
				} else {
					const added = await this.accountHistoryWriter.addFileRows(
						write,
						{account, connection: account.bankConnection, importId: record.id},
						({insert}) =>
							insert([toTransactionInput(current.row, account.currency)], {
								statementNumbering: importNumbering(record),
							}),
						{onFinalDays: 'add'},
					);
					insertedTransactionIds.push(...added.change.writtenIds);
					resolvedTransactionId = added.result[0];
					record.rowsAdded += 1;
				}
				await rows.update(
					{id: current.id, importId: record.id},
					{resolution: request.decision, resolvedTransactionId},
				);
				if (request.decision === 'duplicate')
					await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
				await manager.getRepository(BankImport).update(
					{id: record.id, accountId: ownerId},
					{
						rowsAdded: record.rowsAdded,
						rowsAlreadyPresent: record.rowsAlreadyPresent,
					},
				);
				return {record, insertedTransactionIds};
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {
			kind: 'file-write',
			writtenIds: resolved.insertedTransactionIds,
		});
		const [summary] = await summarizeImports(this.dataSource.manager, ownerId, [resolved.record]);
		return summary;
	}

	async addNeverSentRows(
		ownerId: Account['id'],
		importId: BankImport['id'],
		rowIds: readonly BankImportDoubtfulRow['id'][],
	): Promise<BankImportSummary> {
		const ids = [...new Set(rowIds)];
		const added = await this.open(
			ownerId,
			importId,
			{rows: {ids, kinds: BANK_IMPORT_NEVER_SENT_KINDS}, withoutReadFileConnection: 'row_not_found'},
			async ({record, accounts, write}) => {
				const {manager} = write;
				const current = await manager.getRepository(BankImportDoubtfulRow).find({
					where: {id: In(ids), importId: record.id, kind: In([...BANK_IMPORT_NEVER_SENT_KINDS])},
					order: {id: 'ASC'},
					lock: {mode: 'pessimistic_write'},
				});
				if (current.length !== ids.length) throw importRequestError(404, 'row_not_found');
				if (current.some(({resolution}) => resolution)) throw importRequestError(409, 'row_added');
				const insertedTransactionIds: string[] = [];
				for (const bankAccountId of new Set(current.map(({bankAccountId}) => bankAccountId))) {
					const account = accounts.get(bankAccountId)!;
					const accountRows = current.filter((row) => row.bankAccountId === bankAccountId);
					const added = await this.accountHistoryWriter.addFileRows(
						write,
						{account, connection: account.bankConnection, importId: record.id},
						async ({insert}) => {
							for (const row of accountRows) {
								const [transactionId] = await insert([toTransactionInput(row.row, account.currency)], {
									statementNumbering: importNumbering(record),
								});
								if (row.ownerEdits) {
									await this.persistence.applyOwnerEdits(
										manager.getRepository(BankTransaction),
										ownerId,
										transactionId,
										row.ownerEdits,
										accountBank(account),
									);
								}
								await manager
									.createQueryBuilder()
									.update(BankImportDoubtfulRow)
									.set({resolution: 'new', resolvedTransactionId: transactionId})
									.where('"id" = :id', {id: row.id})
									.andWhere(ownedImportSql(':ownerId'), {ownerId})
									.execute();
							}
						},
						{onFinalDays: 'add'},
					);
					insertedTransactionIds.push(...added.change.writtenIds);
				}
				record.rowsAdded += current.length;
				await manager
					.getRepository(BankImport)
					.update({id: record.id, accountId: ownerId}, {rowsAdded: record.rowsAdded});
				return {record, insertedTransactionIds};
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: added.insertedTransactionIds});
		const [summary] = await summarizeImports(this.dataSource.manager, ownerId, [added.record]);
		return summary;
	}

	private async open<T>(
		ownerId: Account['id'],
		importId: BankImport['id'],
		{rows, withoutReadFileConnection}: Opening,
		work: (opened: OpenedImport) => Promise<T>,
	): Promise<T> {
		const {manager: reader} = this.dataSource;
		const read = await findOwnedImport(reader, ownerId, importId);
		const {found: readRows, accountIds: readAccountIds} = await findOpenedRows(reader, read, rows);
		const accounts = await findOwnedAccounts(reader, ownerId, readAccountIds);
		if (readRows.some(({bankAccountId}) => !accounts.has(bankAccountId))) {
			throw importRequestError(404, 'row_not_found');
		}
		const readFileConnectionId = [...accounts.values()].find(isFileAccount)?.bankConnection.id;
		const recordedUnderFiles = await reader.getRepository(BankConnection).exists({
			where: {id: read.bankConnectionId, accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
		});
		const locks = existingImportLocks(accounts, read, recordedUnderFiles);
		return writeImport(this.accountHistoryWriter, ownerId, locks, async (write) => {
			const {manager} = write;
			if (readRows.some(({importedTransactionId}) => importedTransactionId)) {
				await lockOwnerCorrections(manager, ownerId);
			}
			const record = await lockConnectionThenImport(write, read, recordedUnderFiles);
			const fileConnection = write.fileConnection?.id === readFileConnectionId ? write.fileConnection : null;
			if (readFileConnectionId && !fileConnection && withoutReadFileConnection === 'row_not_found') {
				throw importRequestError(404, 'row_not_found');
			}
			await refuseAccountsMovedSinceRead(manager, ownerId, accounts);
			const {accountIds: currentAccountIds} = await findOpenedRows(manager, record, rows);
			refuseAccountsNotRead(readAccountIds, currentAccountIds);
			return work({record, accounts, write: {...write, fileConnection}});
		});
	}

	private async resolveImportedRowQuestion(
		manager: EntityManager,
		ownerId: Account['id'],
		record: BankImport,
		question: BankImportDoubtfulRow,
		request: ResolveBankImportDoubtfulRowRequest,
	): Promise<void> {
		const transactions = manager.getRepository(BankTransaction);
		const imported = await transactions.findOne({
			where: {id: question.importedTransactionId!, bankAccountId: question.bankAccountId, importId: record.id},
			lock: {mode: 'pessimistic_write'},
		});
		if (!imported) throw importRequestError(404, 'row_not_found');
		let resolvedTransactionId = imported.id;
		if (request.decision === 'duplicate') {
			const candidate =
				request.transactionId && question.candidateTransactionIds.includes(request.transactionId)
					? await transactions.findOne({
							where: {
								id: request.transactionId,
								bankAccountId: question.bankAccountId,
								bankAccount: {bankConnection: {accountId: ownerId}},
							},
							relations: {bankAccount: {bankConnection: true}},
						})
					: null;
			if (!candidate) throw importRequestError(400, 'not_a_candidate');
			await this.persistence.applyOwnerEdits(
				transactions,
				ownerId,
				candidate.id,
				{
					category: isManualCategorySource(imported.categorySource) ? imported.category : null,
					ownTransferOverride: imported.ownTransferOverride,
					leftOutOfTotals: imported.leftOutOfTotals,
					note: imported.note,
					tagIds: (await findTagIds(manager, [imported.id])).get(imported.id) ?? [],
				},
				transactionBank(candidate),
			);
			resolvedTransactionId = candidate.id;
			record.rowsAdded -= 1;
			record.rowsAlreadyPresent += 1;
		}
		await manager.getRepository(BankImportDoubtfulRow).update(
			{id: question.id, importId: record.id},
			{
				resolution: request.decision,
				resolvedTransactionId,
				importedTransactionId: request.decision === 'duplicate' ? null : imported.id,
			},
		);
		if (request.decision === 'duplicate') await transactions.delete({id: imported.id, importId: record.id});
		await manager.getRepository(BankImport).update(
			{id: record.id, accountId: ownerId},
			{
				rowsAdded: record.rowsAdded,
				rowsAlreadyPresent: record.rowsAlreadyPresent,
			},
		);
	}
}

async function findOpenedRows(
	manager: EntityManager,
	{id: importId, bankAccountIds}: BankImport,
	rows: Opening['rows'],
): Promise<{found: BankImportDoubtfulRow[]; accountIds: BankAccount['id'][]}> {
	if (rows === 'all') return {found: [], accountIds: bankAccountIds};
	const {ids, kinds} = rows;
	const found = await manager.getRepository(BankImportDoubtfulRow).find({
		select: {id: true, bankAccountId: true, importedTransactionId: true},
		where: {id: In([...ids]), importId, kind: In([...kinds])},
	});
	if (found.length !== ids.length) throw importRequestError(404, 'row_not_found');
	return {found, accountIds: found.map(({bankAccountId}) => bankAccountId)};
}

function existingImportLocks(
	accounts: ReadonlyMap<BankAccount['id'], BankAccount>,
	read: BankImport,
	recordedUnderFiles: boolean,
): AccountHistoryWriteLocks {
	const touched = [...accounts.values()];
	return {
		syncedConnectionIds: [
			...touched.flatMap((account) => (isFileAccount(account) ? [] : [account.bankConnection.id])),
			...(recordedUnderFiles ? [] : [read.bankConnectionId]),
		],
		...(touched.some(isFileAccount) || recordedUnderFiles ? {fileConnection: 'existing' as const} : {}),
	};
}

async function lockConnectionThenImport(
	{ownerId, manager, fileConnection}: AccountHistoryWrite,
	read: BankImport,
	recordedUnderFiles: boolean,
): Promise<BankImport> {
	let connection: BankConnection | null = null;
	if (!recordedUnderFiles) {
		connection = await manager.getRepository(BankConnection).findOne({
			where: {id: read.bankConnectionId, accountId: ownerId},
			lock: {mode: 'pessimistic_write'},
		});
	} else if (fileConnection?.id === read.bankConnectionId) {
		connection = fileConnection;
	}
	const record = await manager.getRepository(BankImport).findOne({
		where: {id: read.id, accountId: ownerId},
		lock: {mode: 'pessimistic_write'},
	});
	if (!connection || !record) throw importRequestError(404, 'import_not_found');
	return record;
}

async function refuseAccountsMovedSinceRead(
	manager: EntityManager,
	ownerId: Account['id'],
	accounts: ReadonlyMap<BankAccount['id'], BankAccount>,
): Promise<void> {
	if (accounts.size === 0) return;
	const moved = await manager.getRepository(BankAccount).count({
		where: [...accounts.values()].map(({id, bankConnection}) => ({
			id,
			bankConnection: {id: Not(bankConnection.id), accountId: ownerId},
		})),
	});
	if (moved > 0) throw new BankImportRefusalError('account_busy');
}

function refuseAccountsNotRead(readIds: readonly BankAccount['id'][], currentIds: readonly BankAccount['id'][]): void {
	if (currentIds.some((id) => !readIds.includes(id))) throw new BankImportRefusalError('account_busy');
}
