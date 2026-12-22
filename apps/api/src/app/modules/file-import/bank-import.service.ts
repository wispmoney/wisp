import {Injectable, Logger} from '@nestjs/common';
import type {
	BankImportDecidedRow,
	BankImportDoubtfulCandidate,
	BankImportDoubtfulRow as BankImportDoubtfulRowResponse,
	BankImportFileRow,
	BankImportNeverSentKind,
	BankImportNeverSentRow,
	BankImportPreview,
	BankImportPreviewAccount,
	BankImportPreviewCounts,
	BankImportSummary,
	ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';
import {BANK_IMPORT_NEVER_SENT_KINDS} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource, EntityManager, FindOptionsSelect, In, IsNull, Not} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {recordFirstImport} from '@modules/account/account-counts';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankIdentity, accountBank, strongerBankIdentity, transactionBank} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '@modules/banking/banking.utils';
import {isManualCategorySource} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {FileAccountBalanceService} from '@modules/banking/connections/file-account-balance.service';
import {isFileIdentificationHash} from '@modules/banking/connections/file-connection';
import {DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {AccountHistoryWriteBusyError} from '@modules/banking/errors/account-history-write-busy.error';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import type {FinalSyncDays} from '@modules/banking/sync/sync-coverage';
import {
	AccountHistoryWrite,
	AccountHistoryWriteLocks,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';
import {MatchExistingRow, matchDay, matchFor} from '@modules/banking/transactions/bank-transaction-matcher';
import {
	BankTransactionInput,
	BankTransactionPersistenceService,
	findTagIds,
} from '@modules/banking/transactions/bank-transaction-persistence.service';
import {answerImportReminders} from '@modules/import-reminders/import-reminder.service';

import {AccountRows, formatBank} from './account-rows';
import {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {BankImportLayoutService} from './bank-import-layout.service';
import {BankImportRefusalError} from './bank-import-refusal.error';
import {importRequestError} from './bank-import-request.error';
import {BankImport} from './bank-import.entity';
import {readerMisses, recordLayoutMisses} from './layout-misses';
import {StoredMatchRow, findMatchCandidates, matchWindow, toMatchCandidate} from './match-candidates';
import {ImportOutcome, decideOnFinalDays} from './never-sent-rows';
import {ownedImportSql} from './owned-import-sql';
import type {CsvLayout} from './parsers/csv-layout';
import {MAX_ROWS_PER_DROP} from './parsers/parse-limits';
import {NormalizedRow, NormalizedStatement, StatementFormat} from './parsers/parse-result';
import {recordedAccounts} from './recorded-accounts';
import {ParseRunnerService} from './runner/parse-runner.service';
import {RepeatedRows, gapsOutsideCoverage, sum, toMatchRow} from './statement-chain';
import {
	ParsedStatements,
	PlacedStatement,
	PlacementRequest,
	PreviewedStatement,
	StatementPlacementService,
} from './statement-placement.service';

export type BankImportRequest = PlacementRequest & {bankId?: string | null};

type FileKind = {format: StatementFormat; layout: string | null};

type LadderCounts = Pick<
	BankImport,
	| 'rowsAdded'
	| 'rowsMatchedByReference'
	| 'rowsMatchedByBalance'
	| 'rowsMatchedByDate'
	| 'rowsDoubtful'
	| 'rowsNotInBank'
>;

@Injectable()
export class BankImportService {
	private readonly logger = new Logger(BankImportService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly parseRunner: ParseRunnerService,
		private readonly persistence: BankTransactionPersistenceService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly fileAccountBalanceService: FileAccountBalanceService,
		private readonly layoutService: BankImportLayoutService,
		private readonly placement: StatementPlacementService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly clock: Clock,
	) {}

	async importFiles(
		ownerId: Account['id'],
		files: readonly Buffer[],
		request: BankImportRequest = {},
	): Promise<BankImportSummary> {
		const bankId = request.bankId ?? null;
		const drop = await this.parseDrop(ownerId, files, bankId);
		const {statements, kinds, learnedBanks} = drop;
		const plan = await this.placement.plan(ownerId, drop, request);
		const allRows = statements.flatMap(({rows}) => rows);
		const bookingDates = allRows.flatMap(({bookingDate}) => (bookingDate ? [bookingDate] : [])).sort();
		const rowsParsed = allRows.length;

		const result = await this.write(ownerId, plan.locks, async (write) => {
			const {manager, fileConnection} = write;
			const placed = await this.placement.place(write, plan);
			const syncedAccount = placed.find(({connection}) => connection.provider !== BANK_CONNECTION_PROVIDERS.FILE);
			const imports = manager.getRepository(BankImport);
			const record = await imports.save(
				imports.create({
					accountId: ownerId,
					bankConnectionId: (syncedAccount?.connection ?? fileConnection!).id,
					fileHash: hashDrop(files),
					bankId,
					format: kinds.size === 1 ? [...kinds.values()][0].format : 'mixed',
					layout: kinds.size === 1 ? [...kinds.values()][0].layout : null,
					filesCount: files.length,
					rowsParsed,
					rowsAdded: 0,
					rowsAlreadyPresent: 0,
					rowsMatchedByReference: 0,
					rowsMatchedByBalance: 0,
					rowsMatchedByDate: 0,
					rowsDoubtful: 0,
					rowsNotInBank: 0,
					dateFrom: bookingDates[0] ?? null,
					dateTo: bookingDates.at(-1) ?? null,
					...recordedAccounts(
						placed.map(({account, connection, created, rows}) => ({
							bankAccountId: account.id,
							created,
							fromFiles: connection.provider === BANK_CONNECTION_PROVIDERS.FILE,
							closingBalance: rows.closingBalance,
							lastDay:
								rows.byFormat
									.flatMap((part) => part.rows.flatMap(({bookingDate}) => bookingDate ?? []))
									.sort()
									.at(-1) ?? null,
						})),
					),
					statementGaps: placed.flatMap(({rows: {gaps, currency}, account, connection}) => {
						const covered =
							connection.provider !== BANK_CONNECTION_PROVIDERS.FILE &&
							account.syncCoveredFrom &&
							account.syncCoveredThrough
								? {from: account.syncCoveredFrom, through: account.syncCoveredThrough}
								: null;
						return gapsOutsideCoverage(gaps, covered).map((gap) => ({
							bankAccountId: account.id,
							...gap,
							currency,
						}));
					}),
				}),
			);

			await recordFirstImport(manager, ownerId, dateInAppTimeZone(this.clock.now()));
			await recordBankIdentities(manager, ownerId, placed);
			await answerImportReminders(
				manager,
				placed.map(({account}) => account.id),
			);
			await recordLayoutMisses(manager, ownerId, bankId, readerMisses(bankId, kinds.values(), learnedBanks));

			const counts = startingCounts(placed.map(({rows}) => rows.repeated));
			const persistedTransactionIds: string[] = [];
			const placedByAccount = new Map<string, PlacedStatement[]>();
			for (const statement of placed) {
				const {id} = statement.account;
				placedByAccount.set(id, [...(placedByAccount.get(id) ?? []), statement]);
			}
			for (const reaching of placedByAccount.values()) {
				const {account, connection} = reaching[0];
				const added = await this.accountHistoryWriter.addFileRows(
					write,
					{account, connection, importId: record.id},
					async ({finalDays, insert}) =>
						matchOnAccount(
							reaching,
							finalDays,
							(rows, numbering) => findMatchCandidates(manager, ownerId, account.id, rows, numbering),
							async ({format, rows, numbering}, outcomes, newRows, referencesSetAside) => {
								if (referencesSetAside) {
									this.logger.log(
										`Import ${record.id} matched ${rows.length} ${format} row(s) of account ${account.id} without the bank's references: none is the file's`,
									);
								}
								if (newRows.length > 0) {
									await insert(
										newRows.map((row) => toTransactionInput(row, account.currency)),
										{statementNumbering: numbering},
									);
								}
								const doubtful = rows.flatMap((row, rowIndex) => {
									const outcome = outcomes[rowIndex];
									return outcome.kind === 'doubtful' || outcome.kind === 'notInBank'
										? [
												{
													importId: record.id,
													bankAccountId: account.id,
													kind:
														outcome.kind === 'doubtful'
															? ('doubtful' as const)
															: ('not_in_bank' as const),
													row,
													candidateTransactionIds: outcome.candidateIds,
												},
											]
										: [];
								});
								for (const chunk of chunkArray(doubtful, BATCH_WRITE_CHUNK_SIZE)) {
									await manager.getRepository(BankImportDoubtfulRow).insert(chunk);
								}
								addLadderCounts(counts, outcomes);
							},
						),
				);
				persistedTransactionIds.push(...added.change.writtenIds);
				if (added.balance) for (const statement of reaching) Object.assign(statement.account, added.balance);
			}
			const totals = {...counts, rowsAlreadyPresent: alreadyPresent(counts)};
			Object.assign(record, totals);
			await imports.update({id: record.id, accountId: ownerId}, totals);
			if (counts.rowsNotInBank > 0) {
				this.logger.log(
					`Import ${record.id} left out ${counts.rowsNotInBank} row(s) on days bank sync is final for and never sent`,
				);
			}
			return {record, placed, persistedTransactionIds};
		});

		await this.derivedDataRefresh.refresh(ownerId, {
			kind: 'file-write',
			writtenIds: result.persistedTransactionIds,
		});
		return toSummary(
			result.record,
			result.placed.map(({account, connection}) => ({...account, bankConnection: connection})),
			await findRemovedWithImports(this.dataSource.manager, ownerId, [result.record.id]),
		);
	}

	async previewFiles(
		ownerId: Account['id'],
		files: readonly Buffer[],
		request: BankImportRequest = {},
	): Promise<BankImportPreview> {
		const drop = await this.parseDrop(ownerId, files, request.bankId ?? null);
		const placed = await this.placement.preview(await this.placement.plan(ownerId, drop, request));

		const byAccount = new Map<
			string,
			{account: BankImportPreviewAccount; found: BankAccount | null; statements: PreviewedStatement[]}
		>();
		for (const statement of placed) {
			const {account, newAccount, rows} = statement;
			const key = account ? account.id : newAccount.key;
			const days = rows.byFormat.flatMap((part) => part.rows.flatMap((row) => matchDay(row) ?? [])).sort();
			const known = byAccount.get(key);
			if (known) {
				known.statements.push(statement);
				known.account.dateFrom =
					[known.account.dateFrom, days[0]].filter((day) => day != null).sort()[0] ?? null;
				known.account.dateTo =
					[known.account.dateTo, days.at(-1)]
						.filter((day) => day != null)
						.sort()
						.at(-1) ?? null;
				continue;
			}
			const synced = !!account && account.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE;
			const previewed: BankImportPreviewAccount = {
				id: account?.id ?? null,
				name: account ? account.name : newAccount.name,
				alias: account?.alias ?? null,
				details: account?.details ?? null,
				cashAccountType: account?.cashAccountType ?? null,
				maskedIdentifier: account?.maskedIdentifier ?? null,
				currency: rows.currency,
				bankName: account ? accountBank(account) : fileBankName(rows, drop.learnedBanks),
				imported: !synced,
				rowCount: 0,
				rowsAdded: 0,
				rowsAlreadyPresent: 0,
				rowsDoubtful: 0,
				rowsNotInBank: 0,
				dateFrom: days[0] ?? null,
				dateTo: days.at(-1) ?? null,
			};
			byAccount.set(key, {account: previewed, found: account, statements: [statement]});
		}
		for (const {account, found: stored, statements: reaching} of byAccount.values()) {
			account.rowCount = (await previewCounts(reaching, null, () => [])).rowsAdded;
			const finalDays = stored
				? await this.accountHistoryWriter.findFinalSyncDays(this.dataSource.manager, ownerId, stored)
				: null;
			Object.assign(
				account,
				await previewCounts(reaching, finalDays, (rows, numbering) =>
					stored ? findMatchCandidates(this.dataSource.manager, ownerId, stored.id, rows, numbering) : [],
				),
			);
		}
		const days = drop.statements.flatMap(({rows}) => rows.flatMap((row) => matchDay(row) ?? [])).sort();
		const accounts = [...byAccount.values()].map(({account}) => account);
		return {
			rowCount: sum(accounts.map(({rowCount}) => rowCount)),
			rowsAdded: sum(accounts.map(({rowsAdded}) => rowsAdded)),
			rowsAlreadyPresent: sum(accounts.map(({rowsAlreadyPresent}) => rowsAlreadyPresent)),
			rowsDoubtful: sum(accounts.map(({rowsDoubtful}) => rowsDoubtful)),
			rowsNotInBank: sum(accounts.map(({rowsNotInBank}) => rowsNotInBank)),
			dateFrom: days[0] ?? null,
			dateTo: days.at(-1) ?? null,
			accounts,
		};
	}

	async findAll(ownerId: Account['id']): Promise<BankImportSummary[]> {
		const records = await this.dataSource.getRepository(BankImport).find({
			where: {accountId: ownerId},
			order: {createdAt: 'DESC', id: 'DESC'},
		});
		const accounts = await this.findOwnedAccounts(
			ownerId,
			records.flatMap(({bankAccountIds}) => bankAccountIds),
		);
		const removedWith = await findRemovedWithImports(
			this.dataSource.manager,
			ownerId,
			records.map(({id}) => id),
		);
		return records.map((record) => toSummary(record, accounts, removedWith));
	}

	async remove(ownerId: Account['id'], importId: BankImport['id']): Promise<void> {
		const owned = await this.findOwnedImport(ownerId, importId);
		const ownedAccounts = await this.findOwnedAccounts(ownerId, owned.bankAccountIds);
		const fileConnectionId = fileConnectionOf(ownedAccounts);
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		await this.write(ownerId, existingImportLocks(ownedAccounts, owned, recordedUnderFiles), async (write) => {
			const {manager, fileConnection: lockedFileConnection} = write;
			const fileConnection = lockedFileConnection?.id === fileConnectionId ? lockedFileConnection : null;
			const record = await this.lockConnectionThenImport(write, ownerId, owned, recordedUnderFiles);
			await refuseAccountsMovedSinceRead(manager, ownerId, ownedAccounts);
			await manager
				.createQueryBuilder()
				.delete()
				.from(BankTransaction)
				.where('"importId" = :importId', {importId: record.id})
				.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
				.execute();
			await manager.getRepository(BankImport).delete({id: record.id, accountId: ownerId});
			if (fileConnection) {
				await manager
					.createQueryBuilder()
					.delete()
					.from(BankAccount)
					.where('"bankConnectionId" = :connectionId', {connectionId: fileConnection.id})
					.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
					.andWhere(
						`NOT EXISTS (
							SELECT 1 FROM "bank_transactions" bank_transaction
							WHERE bank_transaction."bankAccountId" = "bank_accounts"."id"
						)`,
					)
					.andWhere(
						`NOT EXISTS (
							SELECT 1 FROM "bank_import_doubtful_rows" doubtful
							WHERE doubtful."bankAccountId" = "bank_accounts"."id" AND doubtful."resolution" IS NULL
						)`,
					)
					.execute();
				for (const account of ownedAccounts) {
					if (account.bankConnection.id !== fileConnection.id) continue;
					await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
				}
			}
		});

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: []});
	}

	async findDoubtfulRows(
		ownerId: Account['id'],
		importId: BankImport['id'],
	): Promise<BankImportDoubtfulRowResponse[]> {
		const record = await this.findOwnedImport(ownerId, importId);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: 'doubtful', resolution: IsNull()},
			order: {id: 'ASC'},
		});
		const addedSince = await findAddedSince(this.dataSource.manager, ownerId, rows);
		const candidateIds = [...new Set(rows.flatMap((doubtful) => candidateIdsOf(doubtful, addedSince)))];
		const candidates = candidateIds.length
			? await this.dataSource.getRepository(BankTransaction).find({
					select: DOUBTFUL_CANDIDATE_COLUMNS,
					where: {id: In(candidateIds), bankAccount: {bankConnection: {accountId: ownerId}}},
				})
			: [];
		const candidatesById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
		return rows
			.map((doubtful) => ({
				id: doubtful.id,
				bankAccountId: doubtful.bankAccountId,
				importedTransactionId: doubtful.importedTransactionId,
				row: toFileRow(doubtful.row),
				candidates: candidateIdsOf(doubtful, addedSince).flatMap((id) => {
					const candidate = candidatesById.get(id);
					if (!candidate || candidate.bankAccountId !== doubtful.bankAccountId) return [];
					return [toDoubtfulCandidate(candidate)];
				}),
			}))
			.sort(byRowDay);
	}

	async findDecidedRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportDecidedRow[]> {
		const record = await this.findOwnedImport(ownerId, importId);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: 'doubtful', resolution: Not(IsNull())},
			order: {id: 'ASC'},
		});
		const transactionIds = rows.flatMap(({resolvedTransactionId}) => resolvedTransactionId ?? []);
		const transactions = transactionIds.length
			? await this.dataSource.getRepository(BankTransaction).find({
					select: DOUBTFUL_CANDIDATE_COLUMNS,
					where: {id: In(transactionIds), bankAccount: {bankConnection: {accountId: ownerId}}},
				})
			: [];
		const transactionsById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
		return rows
			.map((decided) => {
				const transaction = decided.resolvedTransactionId
					? transactionsById.get(decided.resolvedTransactionId)
					: undefined;
				return {
					id: decided.id,
					bankAccountId: decided.bankAccountId,
					row: toFileRow(decided.row),
					decision: decided.resolution!,
					transaction: transaction ? toDoubtfulCandidate(transaction) : null,
				};
			})
			.sort(byRowDay);
	}

	async resolveDoubtfulRow(
		ownerId: Account['id'],
		importId: BankImport['id'],
		rowId: BankImportDoubtfulRow['id'],
		request: ResolveBankImportDoubtfulRowRequest,
	): Promise<BankImportSummary> {
		const owned = await this.findOwnedImport(ownerId, importId);
		const doubtful = await this.dataSource
			.getRepository(BankImportDoubtfulRow)
			.findOne({where: {id: rowId, importId: owned.id, kind: 'doubtful'}});
		const [account] = doubtful ? await this.findOwnedAccounts(ownerId, [doubtful.bankAccountId]) : [];
		if (!doubtful || !account?.bankConnection) throw importRequestError(404, 'row_not_found');
		const connection = account.bankConnection;
		const toFiles = connection.provider === BANK_CONNECTION_PROVIDERS.FILE;
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		const resolved = await this.write(
			ownerId,
			existingImportLocks([account], owned, recordedUnderFiles),
			async (write) => {
				const {manager, fileConnection} = write;
				const record = await this.lockConnectionThenImport(write, ownerId, owned, recordedUnderFiles);
				if (toFiles && fileConnection?.id !== connection.id) {
					throw importRequestError(404, 'row_not_found');
				}
				await refuseAccountsMovedSinceRead(manager, ownerId, [account]);
				const rows = manager.getRepository(BankImportDoubtfulRow);
				const current = await rows.findOne({where: {id: doubtful.id}, lock: {mode: 'pessimistic_write'}});
				if (!current) throw importRequestError(404, 'row_not_found');
				if (current.resolution) throw importRequestError(409, 'row_answered');

				let resolvedTransactionId: string;
				const insertedTransactionIds: string[] = [];
				if (current.importedTransactionId) {
					await this.resolveImportedRowQuestion(manager, ownerId, record, current, request);
					return {record, insertedTransactionIds};
				}
				if (request.decision === 'duplicate') {
					const transactionId = request.transactionId;
					const addedSince = await findAddedSince(manager, ownerId, [current]);
					const candidate =
						transactionId && candidateIdsOf(current, addedSince).includes(transactionId)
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
						{account, connection, importId: record.id},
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
				record.rowsDoubtful -= 1;
				await rows.update({id: current.id}, {resolution: request.decision, resolvedTransactionId});
				await manager.getRepository(BankImport).update(
					{id: record.id, accountId: ownerId},
					{
						rowsAdded: record.rowsAdded,
						rowsAlreadyPresent: record.rowsAlreadyPresent,
						rowsDoubtful: record.rowsDoubtful,
					},
				);
				return {record, insertedTransactionIds};
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {
			kind: 'file-write',
			writtenIds: resolved.insertedTransactionIds,
		});
		return this.summaryOf(ownerId, resolved.record);
	}

	async findNeverSentRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportNeverSentRow[]> {
		const record = await this.findOwnedImport(ownerId, importId);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: In([...BANK_IMPORT_NEVER_SENT_KINDS]), resolution: IsNull()},
			order: {id: 'ASC'},
		});
		return rows
			.map(({id, kind, bankAccountId, row}) => ({
				id,
				kind: kind as BankImportNeverSentKind,
				bankAccountId,
				row: toFileRow(row),
			}))
			.sort(byRowDay);
	}

	async addNeverSentRows(
		ownerId: Account['id'],
		importId: BankImport['id'],
		rowIds: readonly string[],
	): Promise<BankImportSummary> {
		const owned = await this.findOwnedImport(ownerId, importId);
		const ids = [...new Set(rowIds)];
		const found = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			select: {id: true, bankAccountId: true},
			where: {id: In(ids), importId: owned.id, kind: In([...BANK_IMPORT_NEVER_SENT_KINDS])},
		});
		if (found.length !== ids.length) throw importRequestError(404, 'row_not_found');
		const accounts = await this.findOwnedAccounts(
			ownerId,
			found.map(({bankAccountId}) => bankAccountId),
		);
		const accountsById = new Map(accounts.map((account) => [account.id, account]));
		if (found.some(({bankAccountId}) => !accountsById.get(bankAccountId)?.bankConnection)) {
			throw importRequestError(404, 'row_not_found');
		}
		const fileConnectionId = fileConnectionOf(accounts);
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		const added = await this.write(
			ownerId,
			existingImportLocks(accounts, owned, recordedUnderFiles),
			async (write) => {
				const {manager, fileConnection} = write;
				const record = await this.lockConnectionThenImport(write, ownerId, owned, recordedUnderFiles);
				if (fileConnectionId && fileConnection?.id !== fileConnectionId) {
					throw importRequestError(404, 'row_not_found');
				}
				await refuseAccountsMovedSinceRead(manager, ownerId, accounts);
				const rows = manager.getRepository(BankImportDoubtfulRow);
				const current = await rows.find({
					where: {id: In(ids), importId: record.id, kind: In([...BANK_IMPORT_NEVER_SENT_KINDS])},
					order: {id: 'ASC'},
					lock: {mode: 'pessimistic_write'},
				});
				if (current.length !== ids.length) throw importRequestError(404, 'row_not_found');
				if (current.some(({resolution}) => resolution)) throw importRequestError(409, 'row_added');
				const insertedTransactionIds: string[] = [];
				for (const bankAccountId of new Set(current.map(({bankAccountId}) => bankAccountId))) {
					const account = accountsById.get(bankAccountId)!;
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
				const removedBySync = current.filter(({kind}) => kind === 'removed_by_sync').length;
				record.rowsAdded += current.length;
				record.rowsNotInBank -= current.length - removedBySync;
				record.rowsRemovedBySync -= removedBySync;
				await manager.getRepository(BankImport).update(
					{id: record.id, accountId: ownerId},
					{
						rowsAdded: record.rowsAdded,
						rowsNotInBank: record.rowsNotInBank,
						rowsRemovedBySync: record.rowsRemovedBySync,
					},
				);
				return {record, insertedTransactionIds};
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: added.insertedTransactionIds});
		return this.summaryOf(ownerId, added.record);
	}

	private async parseDrop(
		ownerId: Account['id'],
		files: readonly Buffer[],
		bankId: string | null,
	): Promise<ParsedStatements & {kinds: ReadonlyMap<string, FileKind>}> {
		const owned = await this.layoutService.ownedLayouts(ownerId);
		const learnedBanks = new Map(owned.map(({id, bank}) => [id, bank]));
		const headerlessLayouts = new Set(owned.filter(unnamedHeaderlessLayout).map(({id}) => id));
		const statements: NormalizedStatement[] = [];
		const kinds = new Map<string, FileKind>();
		const seen = new Map<string, NormalizedStatement[]>();
		const evidenceFiles = new Map<NormalizedStatement, number>();
		let rows = 0;
		for (const [index, file] of files.entries()) {
			const outcome = await this.parseRunner.parse(file, owned);
			if (!outcome.ok) {
				this.logger.log(`Bank import refused: ${outcome.code}${outcome.layout ? ` (${outcome.layout})` : ''}`);
				await recordLayoutMisses(this.dataSource.manager, ownerId, bankId, [
					{outcome: 'refused', refusalCode: outcome.code},
				]);
				throw new BankImportRefusalError(outcome.code, index + 1, undefined, outcome.layout);
			}
			const {formats, layouts} = outcome.result;
			for (const format of formats.filter((format) => format !== 'csv'))
				kinds.set(format, {format, layout: null});
			for (const layout of layouts) kinds.set(`csv:${layout}`, {format: 'csv', layout});
			for (const statement of outcome.result.statements) {
				const key = JSON.stringify({...statement, servicerBic: null});
				const copies = seen.get(key) ?? [];
				const copy = copies.find(
					({servicerBic}) =>
						statement.accountIban !== null ||
						servicerBic === null ||
						statement.servicerBic === null ||
						servicerBic === statement.servicerBic,
				);
				if (copy) {
					if (copy.servicerBic === null && statement.servicerBic !== null) {
						copy.servicerBic = statement.servicerBic;
						evidenceFiles.set(copy, index + 1);
					}
					continue;
				}
				seen.set(key, [...copies, statement]);
				evidenceFiles.set(statement, index + 1);
				rows += statement.rows.length;
				if (rows > MAX_ROWS_PER_DROP) throw new BankImportRefusalError('too_many_rows', index + 1);
				statements.push(statement);
			}
		}
		return {statements, evidenceFiles, kinds, learnedBanks, headerlessLayouts};
	}

	private async write<T>(
		ownerId: Account['id'],
		locks: AccountHistoryWriteLocks,
		work: (write: AccountHistoryWrite) => Promise<T>,
	): Promise<T> {
		try {
			return await this.accountHistoryWriter.write(ownerId, locks, work);
		} catch (error) {
			if (error instanceof AccountHistoryWriteBusyError) throw new BankImportRefusalError('account_busy');
			throw error;
		}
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
		record.rowsDoubtful -= 1;
		await manager.getRepository(BankImportDoubtfulRow).update(
			{id: question.id},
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
				rowsDoubtful: record.rowsDoubtful,
			},
		);
	}

	private async summaryOf(ownerId: Account['id'], record: BankImport): Promise<BankImportSummary> {
		return toSummary(
			record,
			await this.findOwnedAccounts(ownerId, record.bankAccountIds),
			await findRemovedWithImports(this.dataSource.manager, ownerId, [record.id]),
		);
	}

	private async findOwnedImport(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImport> {
		const record = await this.dataSource
			.getRepository(BankImport)
			.findOne({where: {id: importId, accountId: ownerId}});
		if (!record) throw importRequestError(404, 'import_not_found');
		return record;
	}

	private async isRecordedUnderFiles(ownerId: Account['id'], owned: BankImport): Promise<boolean> {
		return this.dataSource.getRepository(BankConnection).exists({
			where: {id: owned.bankConnectionId, accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
		});
	}

	// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": an import locks the connection
	// before the import record.
	private async lockConnectionThenImport(
		{manager, fileConnection}: AccountHistoryWrite,
		ownerId: Account['id'],
		owned: BankImport,
		recordedUnderFiles: boolean,
	): Promise<BankImport> {
		let connection: BankConnection | null = null;
		if (!recordedUnderFiles) {
			connection = await manager.getRepository(BankConnection).findOne({
				where: {id: owned.bankConnectionId, accountId: ownerId},
				lock: {mode: 'pessimistic_write'},
			});
		} else if (fileConnection?.id === owned.bankConnectionId) {
			connection = fileConnection;
		}
		const record = await manager.getRepository(BankImport).findOne({
			where: {id: owned.id, accountId: ownerId},
			lock: {mode: 'pessimistic_write'},
		});
		if (!connection || !record) throw importRequestError(404, 'import_not_found');
		return record;
	}

	private async findOwnedAccounts(ownerId: Account['id'], ids: readonly string[]): Promise<BankAccount[]> {
		const unique = [...new Set(ids)];
		if (unique.length === 0) return [];
		return this.dataSource.getRepository(BankAccount).find({
			where: {id: In(unique), bankConnection: {accountId: ownerId}},
			relations: {bankConnection: true},
		});
	}
}

async function findAddedSince(
	manager: EntityManager,
	ownerId: Account['id'],
	doubtfulRows: readonly BankImportDoubtfulRow[],
): Promise<Map<BankImportDoubtfulRow['id'], string[]>> {
	const heldOut = doubtfulRows.filter(({importedTransactionId}) => !importedTransactionId);
	if (!heldOut.length) return new Map();
	const {rows: found} = await rawQuery<{doubtfulId: string; transactionId: string}>(
		manager,
		`SELECT doubtful."id" AS "doubtfulId", bank_transaction."id" AS "transactionId"
		FROM "bank_import_doubtful_rows" doubtful
		JOIN "bank_transactions" bank_transaction
			ON bank_transaction."bankAccountId" = doubtful."bankAccountId"
			AND bank_transaction."importId" IS NOT NULL
			AND bank_transaction."importId" <> doubtful."importId"
			AND bank_transaction."createdAt" > doubtful."createdAt"
			AND bank_transaction."amount" = (doubtful."row"->>'amount')::numeric
			AND bank_transaction."currency" = doubtful."row"->>'currency'
			AND bank_transaction."bookingDate" = COALESCE(doubtful."row"->>'bookingDate', doubtful."row"->>'valueDate')::date
		WHERE doubtful."id" = ANY($1::uuid[]) AND ${ownedBankAccountSql('$2', 'bank_transaction."bankAccountId"')}
		ORDER BY bank_transaction."createdAt", bank_transaction."id"`,
		[heldOut.map(({id}) => id), ownerId],
	);
	const byDoubtful = new Map<string, string[]>();
	for (const {doubtfulId, transactionId} of found) {
		byDoubtful.set(doubtfulId, [...(byDoubtful.get(doubtfulId) ?? []), transactionId]);
	}
	return byDoubtful;
}

function candidateIdsOf(
	doubtful: BankImportDoubtfulRow,
	addedSince: ReadonlyMap<BankImportDoubtfulRow['id'], string[]>,
): string[] {
	return [...new Set([...doubtful.candidateTransactionIds, ...(addedSince.get(doubtful.id) ?? [])])];
}

function fileConnectionOf(accounts: readonly BankAccount[]): BankConnection['id'] | undefined {
	return accounts.find(({bankConnection}) => bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE)
		?.bankConnection.id;
}

function existingImportLocks(
	accounts: readonly BankAccount[],
	owned: BankImport,
	recordedUnderFiles: boolean,
): AccountHistoryWriteLocks {
	return {
		syncedConnectionIds: [
			...accounts.flatMap(({bankConnection}) =>
				bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE ? [] : [bankConnection.id],
			),
			...(recordedUnderFiles ? [] : [owned.bankConnectionId]),
		],
		...(fileConnectionOf(accounts) || recordedUnderFiles ? {fileConnection: 'existing' as const} : {}),
	};
}

// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": a write whose accounts moved after
// it read them is `account_busy`.
async function refuseAccountsMovedSinceRead(
	manager: EntityManager,
	ownerId: Account['id'],
	accounts: readonly BankAccount[],
): Promise<void> {
	if (accounts.length === 0) return;
	const moved = await manager.getRepository(BankAccount).count({
		where: accounts.map(({id, bankConnection}) => ({
			id,
			bankConnection: {id: Not(bankConnection.id), accountId: ownerId},
		})),
	});
	if (moved > 0) throw new BankImportRefusalError('account_busy');
}

function toTransactionInput(row: NormalizedRow, accountCurrency: string): BankTransactionInput {
	const bookingDate = row.bookingDate ?? row.valueDate ?? row.transactionDate;
	return {
		entryReference: row.bankReference ?? undefined,
		amount: row.amount,
		currency: row.currency,
		creditDebitIndicator: row.creditDebitIndicator,
		status: 'BOOK',
		transactionDate: row.transactionDate ?? undefined,
		bookingDate: bookingDate ?? undefined,
		...(!row.bookingDate && bookingDate ? {bookingDateFilled: true} : {}),
		valueDate: row.valueDate ?? undefined,
		description: row.description ?? undefined,
		counterpartyName: row.counterpartyName ?? undefined,
		counterpartyIban: row.counterpartyIban ?? undefined,
		remittanceInformation: row.remittanceInformation ?? undefined,
		bankTransactionCode: row.bankTransactionCode ?? undefined,
		bankTransactionSubCode: row.bankTransactionSubCode ?? undefined,
		balanceAfterAmount: row.balanceAfter ?? undefined,
		balanceAfterCurrency: row.balanceAfter ? accountCurrency : undefined,
		referenceNumber: row.referenceNumber ?? undefined,
	};
}

function hashDrop(files: readonly Buffer[]): string {
	const hashes = files.map((file) => createHash('sha256').update(file).digest('hex'));
	if (hashes.length === 1) return hashes[0];
	return createHash('sha256').update(hashes.sort().join('\n')).digest('hex');
}

async function findRemovedWithImports(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly BankImport['id'][],
): Promise<Set<string>> {
	if (importIds.length === 0) return new Set();
	const {rows} = await rawQuery<{importId: string; bankAccountId: string}>(
		manager,
		`SELECT DISTINCT bank_import."id" AS "importId", bank_account."id" AS "bankAccountId"
		FROM "bank_imports" bank_import
		CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") named("id")
		JOIN "bank_accounts" bank_account ON bank_account."id" = named."id"
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			AND connection."provider" = $3
		WHERE bank_import."accountId" = $1 AND bank_import."id" = ANY($2::uuid[])
			AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
			AND NOT EXISTS (
				SELECT 1 FROM "bank_transactions" row
				WHERE row."bankAccountId" = bank_account."id" AND row."importId" IS DISTINCT FROM bank_import."id"
			)
			AND NOT EXISTS (
				SELECT 1 FROM "bank_import_doubtful_rows" doubtful
				WHERE doubtful."bankAccountId" = bank_account."id" AND doubtful."resolution" IS NULL
					AND doubtful."importId" <> bank_import."id"
			)`,
		[ownerId, importIds, BANK_CONNECTION_PROVIDERS.FILE],
	);
	return new Set(rows.map(({importId, bankAccountId}) => `${importId}:${bankAccountId}`));
}

function toSummary(
	record: BankImport,
	accounts: readonly BankAccount[],
	removedWith: ReadonlySet<string>,
): BankImportSummary {
	const accountsById = new Map(accounts.map((account) => [account.id, account]));
	const accountIds = [...new Set(record.bankAccountIds)];
	return {
		id: record.id,
		bankId: record.bankId,
		format: record.format,
		layout: record.layout,
		filesCount: record.filesCount,
		rowsParsed: record.rowsParsed,
		rowsAdded: record.rowsAdded,
		rowsAlreadyPresent: record.rowsAlreadyPresent,
		rowsMatchedByReference: record.rowsMatchedByReference,
		rowsMatchedByBalance: record.rowsMatchedByBalance,
		rowsMatchedByDate: record.rowsMatchedByDate,
		rowsDoubtful: record.rowsDoubtful,
		rowsNotInBank: record.rowsNotInBank,
		rowsRemovedBySync: record.rowsRemovedBySync,
		dateFrom: record.dateFrom,
		dateTo: record.dateTo,
		accounts: accountIds.flatMap((id) => {
			const account = accountsById.get(id);
			if (!account) return [];
			return [
				{
					id,
					name: account.name,
					currency: account.currency,
					created: record.createdBankAccountIds.includes(id),
					removedWithImport: removedWith.has(`${record.id}:${id}`),
				},
			];
		}),
		accountsWithoutBalance: accountIds.flatMap((id) => {
			const account = accountsById.get(id);
			if (
				!account ||
				account.bankConnection?.provider !== BANK_CONNECTION_PROVIDERS.FILE ||
				account.currentBalanceAmount !== null
			) {
				return [];
			}
			return [{id, name: account.name, currency: account.currency}];
		}),
		statementGaps: record.statementGaps,
		createdAt: record.createdAt.toISOString(),
	};
}

async function recordBankIdentities(
	manager: EntityManager,
	ownerId: Account['id'],
	placed: readonly PlacedStatement[],
): Promise<void> {
	const evidence = new Map<BankAccount['id'], BankIdentity>();
	const names = new Map<BankIdentity, string | null>();
	for (const {account, bankEvidence} of placed) {
		if (account.bankIdentity || !isFileIdentificationHash(account.identificationHash)) continue;
		for (const {identity, name} of bankEvidence) {
			evidence.set(account.id, strongerBankIdentity(evidence.get(account.id) ?? null, identity)!);
			if (!names.has(identity)) names.set(identity, name);
		}
	}
	for (const [accountId, identity] of evidence) {
		await manager
			.createQueryBuilder()
			.update(BankAccount)
			.set({...KEEP_UPDATED_AT, bankIdentity: identity, bankName: names.get(identity) ?? null})
			.where('"id" = :accountId', {accountId})
			.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
			.andWhere('"bankConnectionId" IN (SELECT "id" FROM "bank_connections" WHERE "provider" = :provider)', {
				provider: BANK_CONNECTION_PROVIDERS.FILE,
			})
			.execute();
	}
	for (const {account} of placed) {
		account.bankIdentity = evidence.get(account.id) ?? account.bankIdentity;
		account.bankName = evidence.has(account.id) ? (names.get(evidence.get(account.id)!) ?? null) : account.bankName;
	}
}

async function matchOnAccount(
	statements: ReadonlyArray<Pick<PlacedStatement, 'rows' | 'matching'>>,
	finalDays: FinalSyncDays | null,
	findCandidates: (
		rows: readonly NormalizedRow[],
		numbering: string | null,
	) => MatchExistingRow[] | Promise<MatchExistingRow[]>,
	record: (
		part: AccountRows['byFormat'][number] & {numbering: string},
		outcomes: ImportOutcome[],
		newRows: NormalizedRow[],
		referencesSetAside: boolean,
	) => void | Promise<void>,
): Promise<void> {
	for (const {matching, rows: accountRows} of statements) {
		for (const part of accountRows.byFormat) {
			const numbering = statementNumbering(part.format, part.layout);
			const candidates = await findCandidates(
				part.rows,
				matching === 'statementBetweenNumberings' ? numbering : null,
			);
			const ladder = matchFor(matching, part.rows.map(toMatchRow), candidates);
			const outcomes = decideOnFinalDays(part.rows, ladder.outcomes, finalDays);
			const added = new Set(part.rows.filter((_, index) => outcomes[index].kind === 'new'));
			const newRows = part.newestFirst.filter((row) => added.has(row));
			await record({...part, numbering}, outcomes, newRows, ladder.referencesSetAside);
		}
	}
}

const PREVIEWED_IMPORT_ID = 'preview';
const PREVIEWED_FIRST_RANK = 8.64e15;

async function previewCounts(
	statements: ReadonlyArray<Pick<PlacedStatement, 'rows' | 'matching'>>,
	finalDays: FinalSyncDays | null,
	findStored: (
		rows: readonly NormalizedRow[],
		numbering: string | null,
	) => Promise<MatchExistingRow[]> | MatchExistingRow[],
): Promise<BankImportPreviewCounts> {
	const added: Array<StoredMatchRow & Pick<BankTransaction, 'transactionDate'>> = [];
	const counts = startingCounts(statements.map(({rows}) => rows.repeated));
	await matchOnAccount(
		statements,
		finalDays,
		async (rows, numbering) => {
			const window = matchWindow(rows);
			return [
				...(await findStored(rows, numbering)),
				...(window ? added.filter(window.contains).map((row) => toMatchCandidate(row, numbering)) : []),
			];
		},
		({numbering}, outcomes, newRows) => {
			addLadderCounts(counts, outcomes);
			for (const row of newRows) {
				const input = toTransactionInput(row, row.currency);
				added.push({
					id: `${PREVIEWED_IMPORT_ID}-${String(added.length).padStart(6, '0')}`,
					createdAt: new Date(PREVIEWED_FIRST_RANK - added.length),
					amount: input.amount,
					currency: input.currency,
					bookingDate: input.bookingDate ?? null,
					valueDate: input.valueDate ?? null,
					transactionDate: input.transactionDate ?? null,
					balanceAfterAmount: input.balanceAfterAmount ?? null,
					entryReference: input.entryReference ?? null,
					counterpartyName: input.counterpartyName ?? null,
					description: input.description ?? null,
					importId: PREVIEWED_IMPORT_ID,
					statementNumbering: numbering,
				});
			}
		},
	);
	return {
		rowsAdded: counts.rowsAdded,
		rowsAlreadyPresent: alreadyPresent(counts),
		rowsDoubtful: counts.rowsDoubtful,
		rowsNotInBank: counts.rowsNotInBank,
	};
}

function fileBankName(rows: AccountRows, learnedBanks: ReadonlyMap<string, string>): string | null {
	if (rows.bank) return rows.bank;
	for (const {format, layout} of rows.byFormat) {
		const bank = formatBank(format, layout, learnedBanks);
		if (bank) return bank;
	}
	return null;
}

export function statementNumbering(format: StatementFormat, layout: string | null): string {
	return layout ? `${format}:${layout}` : format;
}

function importNumbering({format, layout}: BankImport): string | null {
	return format === 'mixed' ? null : statementNumbering(format, layout);
}

function unnamedHeaderlessLayout(layout: CsvLayout): boolean {
	return !('header' in layout.recognize) && layout.accountIban === undefined && layout.accountIbanLine === undefined;
}

const DOUBTFUL_CANDIDATE_COLUMNS = {
	id: true,
	bankAccountId: true,
	transactionDate: true,
	bookingDate: true,
	valueDate: true,
	amount: true,
	currency: true,
	displayDescription: true,
	counterpartyName: true,
} as const satisfies FindOptionsSelect<BankTransaction>;

function toDoubtfulCandidate(transaction: BankTransaction): BankImportDoubtfulCandidate {
	return {
		id: transaction.id,
		transactionDate: transaction.transactionDate,
		bookingDate: transaction.bookingDate,
		valueDate: transaction.valueDate,
		amount: transaction.amount,
		currency: transaction.currency,
		displayDescription: transaction.displayDescription,
		counterpartyName: transaction.counterpartyName,
	};
}

function byRowDay(left: {row: BankImportFileRow}, right: {row: BankImportFileRow}): number {
	return (matchDay(left.row) ?? '').localeCompare(matchDay(right.row) ?? '');
}

function toFileRow(row: NormalizedRow): BankImportFileRow {
	return {
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		amount: row.amount,
		currency: row.currency,
		balanceAfter: row.balanceAfter,
		bankReference: row.bankReference,
		counterpartyName: row.counterpartyName,
		description: row.description,
		remittanceInformation: row.remittanceInformation,
	};
}

function startingCounts(repeated: readonly RepeatedRows[]): LadderCounts {
	return {
		rowsAdded: 0,
		rowsMatchedByReference: sum(repeated.map(({reference}) => reference)),
		rowsMatchedByBalance: sum(repeated.map(({balance}) => balance)),
		rowsMatchedByDate: sum(repeated.map(({date}) => date)),
		rowsDoubtful: 0,
		rowsNotInBank: 0,
	};
}

function alreadyPresent(counts: LadderCounts): number {
	return counts.rowsMatchedByReference + counts.rowsMatchedByBalance + counts.rowsMatchedByDate;
}

function addLadderCounts(counts: LadderCounts, outcomes: readonly ImportOutcome[]): void {
	for (const outcome of outcomes) {
		if (outcome.kind === 'new') counts.rowsAdded += 1;
		else if (outcome.kind === 'doubtful') counts.rowsDoubtful += 1;
		else if (outcome.kind === 'notInBank') counts.rowsNotInBank += 1;
		else if (outcome.step === 'reference') counts.rowsMatchedByReference += 1;
		else if (outcome.step === 'balance') counts.rowsMatchedByBalance += 1;
		else counts.rowsMatchedByDate += 1;
	}
}
