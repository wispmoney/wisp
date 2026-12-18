import {BadRequestException, ConflictException, Injectable, Logger, NotFoundException} from '@nestjs/common';
import type {
	BankImportAccountCandidate,
	BankImportAccountQuestion,
	BankImportDecidedRow,
	BankImportDoubtfulCandidate,
	BankImportDoubtfulRow as BankImportDoubtfulRowResponse,
	BankImportFileRow,
	BankImportLayoutPreview,
	BankImportNeverSentKind,
	BankImportNeverSentRow,
	BankImportPreview,
	BankImportPreviewAccount,
	BankImportPreviewCounts,
	BankImportSummary,
	ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';
import {bankNameKey} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {Between, DataSource, EntityManager, FindOperator, In, IsNull, Not} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {recordFirstImport} from '@modules/account/account-counts';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {
	BankIdentity,
	bicBankIdentity,
	differentBanks,
	identityBankName,
	namedBank,
	strongerBankIdentity,
} from '@modules/banking/bank-identity';
import {
	MATCH_WINDOW_DAYS,
	MatchExistingRow,
	MatchOutcome,
	REFERENCE_FALLBACK_MIN_PROBED_ROWS_BETWEEN_FILES,
	matchDay,
	matchTransactions,
	matchWithReferenceFallback,
} from '@modules/banking/bank-transaction-matcher';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, addDays, chunkArray} from '@modules/banking/banking.utils';
import {isManualCategorySource} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {AccountHistoryWriteBusyError} from '@modules/banking/errors/account-history-write-busy.error';
import {isIbanIdentificationHash, verifyIbanAgainstIdentificationHash} from '@modules/banking/own-transfer/iban';
import {
	AccountHistoryWrite,
	AccountHistoryWriteLocks,
	AccountHistoryWriterService,
} from '@modules/banking/services/account-history-writer.service';
import {
	BankTransactionInput,
	BankTransactionPersistenceService,
	findTagIds,
} from '@modules/banking/services/bank-transaction-persistence.service';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/services/banking-sync.constants';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {FileAccountBalanceService} from '@modules/banking/services/file-account-balance.service';
import {fileAccountProviderId} from '@modules/banking/services/file-connection';
import type {FinalSyncDays} from '@modules/banking/sync-coverage';
import {answerImportReminders} from '@modules/import-reminders/import-reminder.service';

import {BANK_IMPORT_NEVER_SENT_ROW_KINDS, BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {BankImportLayoutService, previewOfRows, previewRow} from './bank-import-layout.service';
import {BankImportRefusalException} from './bank-import-refusal.exception';
import {BankImport} from './bank-import.entity';
import {readerMisses, recordLayoutMisses} from './layout-misses';
import {ImportOutcome, decideOnFinalDays} from './never-sent-rows';
import type {CsvLayout} from './parsers/csv-layout';
import {CSV_LAYOUTS} from './parsers/csv-layouts';
import {MAX_ROWS_PER_DROP} from './parsers/parse-limits';
import {
	FORMAT_BANKS,
	NormalizedRow,
	NormalizedStatement,
	StatementBalance,
	StatementFormat,
} from './parsers/parse-result';
import {recordedAccounts} from './recorded-accounts';
import {ParseRunnerService} from './runner/parse-runner.service';
import {RepeatedRows, StatementGap, gapsOutsideCoverage, joinStatements} from './statement-chain';

export const BANK_IMPORT_NOT_FOUND = 'Import not found.';
export const BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND = 'Row not found.';
const BANK_IMPORT_NOT_SAVED = "Couldn't save the import. Try again.";
const BANK_IMPORT_DOUBTFUL_ROW_RESOLVED = 'This row has already been decided.';
const BANK_IMPORT_NOT_A_CANDIDATE = 'Choose one of the transactions this row may be.';
const BANK_IMPORT_ROW_ADDED = 'One of these rows has already been added.';
const FILE_IDENTIFICATION_PREFIX = 'file:';
const PREVIEW_ROWS_PER_FILE = 2;
const MAX_PREVIEW_ROWS = 10;
/**
 * A statement that names no account, routed by its bank to a synced account, is only checked against that account
 * when at least this many of its rows fall within the dates the account already holds; with fewer there is too little
 * to compare. A chosen value, not a measured one.
 */
export const UNCONFIRMED_TARGET_MIN_OVERLAP_ROWS = 5;
/**
 * The share of those rows the account must already hold for the statement to be its own, as numerator and
 * denominator so the check stays in integers. From a one-off check of real exports (no fixture in the repo):
 * dropped on the wrong account, under 3% of the overlapping rows matched by coincidence (equal amounts on nearby
 * days); on the right account, over 99% matched. One half sits well between them.
 */
export const UNCONFIRMED_TARGET_MIN_MATCH_SHARE = {numerator: 1, denominator: 2} as const;

export const ACCOUNT_CHOICE_NEW = 'new';
export type AccountChoices = ReadonlyMap<string, string>;
export type BankImportRequest = {
	bankAccountId?: BankAccount['id'] | null;
	accountChoices?: AccountChoices;
	bankId?: string | null;
};

export type AccountRows = {
	identifier: string;
	iban: string | null;
	bank: string | null;
	/**
	 * For a statement that names an account: the bank of the owner's saved layout that read it, null when no saved
	 * layout did. Its IBAN then came from a column or line the model chose, so it must be confirmed like a bank.
	 */
	learnedBank: string | null;
	/** Never part of the account key. `name`: how a name identity's bank is spelled; null for a BIC. */
	bankEvidence: Array<{identity: BankIdentity; name: string | null; file: number}>;
	currency: string;
	byFormat: {
		format: StatementFormat;
		layout: string | null;
		learned: boolean;
		rows: NormalizedRow[];
		/** `rows` as listed newest first (`joinStatements`): the order new rows are stored in. */
		newestFirst: NormalizedRow[];
		byStatement: NormalizedRow[][];
	}[];
	repeated: RepeatedRows;
	gaps: StatementGap[];
	closingBalance: StatementBalance | null;
};

/**
 * The order the formats of one account in one drop are matched in: each format's rows meet the rows the formats
 * before it added as if they were already stored, so one payment exported in several formats is imported once.
 */
const FORMAT_ORDER: readonly StatementFormat[] = [
	'camt053',
	'mt940',
	'abnAmroTxt',
	'revolutCsv',
	'revolutXlsx',
	'csv',
	'ofx',
];

/**
 * `confirmed`: the statement names the synced account (its IBAN, or a bank code and account number that IBAN holds)
 * or the owner chose it, the only cases its rows may be matched without the bank's references.
 */
type Target =
	{kind: 'synced'; account: BankAccount; confirmed: boolean} | {kind: 'file'; account?: BankAccount; bank?: string};

type RoutedTarget = {target: Target; check: AccountRows | null};

type ImportedAccount = {account: BankAccount; connection: BankConnection; created: boolean};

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
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly clock: Clock,
	) {}

	async importFiles(
		ownerId: Account['id'],
		files: readonly Buffer[],
		request: BankImportRequest = {},
	): Promise<BankImportSummary> {
		const bankId = request.bankId ?? null;
		const {statements, kinds, learnedBanks, headerlessLayouts, accountRows, targets, syncedConnectionIds} =
			await this.planDrop(ownerId, files, request);
		const allRows = statements.flatMap(({rows}) => rows);
		const bookingDates = allRows.flatMap(({bookingDate}) => (bookingDate ? [bookingDate] : [])).sort();
		const rowsParsed = allRows.length;

		const toFiles = targets.length === 0 || targets.some(({kind}) => kind === 'file');
		const result = await this.write(
			ownerId,
			{syncedConnectionIds, ...(toFiles ? {fileConnection: 'create'} : {})},
			async (write) => {
				const {manager, fileConnection} = write;
				if (toFiles && !fileConnection) throw new ConflictException(BANK_IMPORT_NOT_SAVED);
				const accounts = await this.resolveTargets(manager, ownerId, accountRows, targets, fileConnection);
				const accountStatements = accounts.map((imported, index) => ({
					...imported,
					rows: placedEvidence(accountRows[index], imported.account, headerlessLayouts),
				}));
				refuseBankConflicts(
					accountStatements.map(({account, connection, rows}) => ({
						bankIdentity: account.bankIdentity,
						fromFiles: connection.provider === BANK_CONNECTION_PROVIDERS.FILE,
						rows,
					})),
				);
				const syncedAccount = accounts.find(
					({connection}) => connection.provider !== BANK_CONNECTION_PROVIDERS.FILE,
				);
				const imports = manager.getRepository(BankImport);
				const record = await imports.save(
					imports.create({
						accountId: ownerId,
						// Removing the synced connection takes the record along with the rows it tracks; removing the
						// imported-files connection takes only its own accounts, and the record still removes the rest.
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
							accounts.map(({account, connection, created}, index) => ({
								bankAccountId: account.id,
								created,
								fromFiles: connection.provider === BANK_CONNECTION_PROVIDERS.FILE,
								closingBalance: accountRows[index].closingBalance,
								lastDay:
									accountRows[index].byFormat
										.flatMap((part) => part.rows.flatMap(({bookingDate}) => bookingDate ?? []))
										.sort()
										.at(-1) ?? null,
							})),
						),
						// On a synced account only the days its bank sync does not cover can be missing from Wisp.
						statementGaps: accountRows.flatMap(({gaps, currency}, index) => {
							const {account, connection} = accounts[index];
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
				await recordBankIdentities(manager, ownerId, accountStatements);
				await answerImportReminders(
					manager,
					accounts.map(({account}) => account.id),
				);
				// Recorded with the import, so a drop refused here and sent again counts once.
				await recordLayoutMisses(manager, ownerId, bankId, readerMisses(bankId, kinds.values(), learnedBanks));

				// Rows one statement of the drop repeats from another are already present, as on a later drop.
				const counts: LadderCounts = {
					rowsAdded: 0,
					rowsMatchedByReference: sum(accountRows.map(({repeated}) => repeated.reference)),
					rowsMatchedByBalance: sum(accountRows.map(({repeated}) => repeated.balance)),
					rowsMatchedByDate: sum(accountRows.map(({repeated}) => repeated.date)),
					rowsDoubtful: 0,
					rowsNotInBank: 0,
				};
				const persistedTransactionIds: string[] = [];
				// Two statements of a drop (an export naming the account and one naming only its bank) can reach one
				// account: its rows are added in one write to it, statement by statement in drop order.
				const statementsByAccount = new Map<string, number[]>();
				for (const [index, {account}] of accounts.entries()) {
					statementsByAccount.set(account.id, [...(statementsByAccount.get(account.id) ?? []), index]);
				}
				for (const indexes of statementsByAccount.values()) {
					const {account, connection} = accounts[indexes[0]];
					// Final days are read under the sync lock, which every write of coverage and pending rows holds.
					const added = await this.accountHistoryWriter.addFileRows(
						write,
						{account, connection, importId: record.id},
						async ({finalDays, insert}) =>
							matchOnAccount(
								indexes.map((index) => ({target: targets[index], rows: accountRows[index]})),
								finalDays,
								(rows, numbering) =>
									this.findMatchCandidates(manager, ownerId, account.id, rows, numbering),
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
					if (added.balance)
						for (const index of indexes) Object.assign(accounts[index].account, added.balance);
				}
				Object.assign(record, counts, {
					rowsAlreadyPresent:
						counts.rowsMatchedByReference + counts.rowsMatchedByBalance + counts.rowsMatchedByDate,
				});
				await imports.update(
					{id: record.id, accountId: ownerId},
					{...counts, rowsAlreadyPresent: record.rowsAlreadyPresent},
				);
				if (counts.rowsNotInBank > 0) {
					// Counts only: a bank that keeps leaving out a kind of payment shows up here.
					this.logger.log(
						`Import ${record.id} left out ${counts.rowsNotInBank} row(s) on days bank sync is final for and never sent`,
					);
				}
				return {record, accounts, persistedTransactionIds};
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {
			kind: 'file-write',
			writtenIds: result.persistedTransactionIds,
		});
		return toSummary(
			result.record,
			result.accounts.map(({account, connection}) => ({...account, bankConnection: connection})),
			await findRemovedWithImports(this.dataSource.manager, ownerId, [result.record.id]),
		);
	}

	async previewFiles(
		ownerId: Account['id'],
		files: readonly Buffer[],
		request: BankImportRequest = {},
	): Promise<BankImportPreview> {
		const {statements, learnedBanks, headerlessLayouts, accountRows, targets} = await this.planDrop(
			ownerId,
			files,
			request,
		);
		const fileAccounts = await this.loadFileAccounts(
			ownerId,
			targets.flatMap((target, index) => (target.account ? [] : [accountRows[index].currency])),
		);
		const found = targets.map((target, index) => {
			if (target.account)
				return {account: target.account, placed: accountRows[index], rows: accountRows[index], target};
			const placed =
				target.kind === 'file' && target.bank
					? withoutAccount(accountRows[index], target.bank)
					: accountRows[index];
			const {account, identity} = fileAccounts.find(placed);
			return {account, identity, placed, rows: accountRows[index], target};
		});
		refuseBankConflicts(
			found.map(({account, rows}) => ({
				bankIdentity: account?.bankIdentity ?? null,
				fromFiles: !account || account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE,
				rows: account ? placedEvidence(rows, account, headerlessLayouts) : rows,
			})),
		);

		// Two statements reaching one account are one account of the import, as its summary lists them: an account it
		// creates for rows of a bank, a file that names none or one answered `new`, is that bank's, named ignoring case
		// and spacing, as `FileAccounts` finds it.
		const byAccount = new Map<
			string,
			{account: BankImportPreviewAccount; found: BankAccount | null; statements: AccountStatement[]}
		>();
		for (const entry of found) {
			const {account, rows, target} = entry;
			const key =
				account?.id ??
				(entry.placed.bank
					? `new-bank:${bankNameKey(entry.placed.bank)}:${rows.currency}`
					: `new:${entry.identity!.providerAccountId}`);
			const days = rows.byFormat.flatMap((part) => part.rows.flatMap((row) => matchDay(row) ?? [])).sort();
			const known = byAccount.get(key);
			if (known) {
				known.statements.push({target, rows});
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
				name: account ? account.name : entry.identity!.name,
				alias: account?.alias ?? null,
				details: account?.details ?? null,
				cashAccountType: account?.cashAccountType ?? null,
				maskedIdentifier: account?.maskedIdentifier ?? null,
				currency: rows.currency,
				bankName: synced ? account.bankConnection.aspspName.trim() : fileBankName(rows, learnedBanks),
				imported: !synced,
				rowCount: 0,
				rowsAdded: 0,
				rowsAlreadyPresent: 0,
				rowsDoubtful: 0,
				rowsNotInBank: 0,
				dateFrom: days[0] ?? null,
				dateTo: days.at(-1) ?? null,
			};
			byAccount.set(key, {account: previewed, found: account ?? null, statements: [{target, rows}]});
		}
		for (const {account, found: stored, statements: reaching} of byAccount.values()) {
			account.rowCount = (await previewCounts(reaching, null, () => [])).rowsAdded;
			const finalDays = stored
				? await this.accountHistoryWriter.findFinalSyncDays(this.dataSource.manager, ownerId, stored)
				: null;
			Object.assign(
				account,
				await previewCounts(reaching, finalDays, (rows, numbering) =>
					stored
						? this.findMatchCandidates(this.dataSource.manager, ownerId, stored.id, rows, numbering)
						: [],
				),
			);
		}
		const days = statements.flatMap(({rows}) => rows.flatMap((row) => matchDay(row) ?? [])).sort();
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

	private async planDrop(
		ownerId: Account['id'],
		files: readonly Buffer[],
		{bankAccountId = null, accountChoices = new Map(), bankId = null}: BankImportRequest,
	) {
		const parsed = await this.parseDrop(ownerId, files, bankId);
		const accountRows = groupByAccount(parsed.statements, parsed.learnedBanks, parsed.evidenceFiles);
		const targets = bankAccountId
			? [await this.findNamedTarget(ownerId, bankAccountId, accountRows)]
			: await this.findRoutedTargets(ownerId, accountRows, accountChoices, parsed.headerlessLayouts);
		const syncedConnectionIds = [
			...new Set(
				targets.flatMap((target) => (target.kind === 'synced' ? [target.account.bankConnection.id] : [])),
			),
		];
		// The record hangs on one connection and goes with it, so a drop may write to one synced connection at most.
		if (syncedConnectionIds.length > 1) throw new BankImportRefusalException('multiple_bank_connections');
		return {...parsed, accountRows, targets, syncedConnectionIds};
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

	/**
	 * Deletes the import's rows and then its record, whose questions go with it by their foreign key. Rows a sync took
	 * over are no longer the import's own. Pointers to deleted rows (own-transfer and exchange counterparts) are cleared
	 * by their foreign keys and recomputed after.
	 */
	async remove(ownerId: Account['id'], importId: BankImport['id']): Promise<void> {
		const owned = await this.findOwnedImport(ownerId, importId);
		const ownedAccounts = await this.findOwnedAccounts(ownerId, owned.bankAccountIds);
		const fileConnectionId = ownedAccounts.find(
			({bankConnection}) => bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE,
		)?.bankConnection.id;
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		await this.write(
			ownerId,
			{
				syncedConnectionIds: [
					...ownedAccounts.flatMap((account) =>
						account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE
							? []
							: [account.bankConnection.id],
					),
					...recordSyncLease(owned, recordedUnderFiles),
				],
				...(fileConnectionId || recordedUnderFiles ? {fileConnection: 'existing'} : {}),
			},
			async (write) => {
				const {manager, fileConnection: lockedFileConnection} = write;
				const fileConnection = lockedFileConnection?.id === fileConnectionId ? lockedFileConnection : null;
				const {record} = await this.lockImport(write, ownerId, owned, recordedUnderFiles);
				await refuseMovedAccounts(manager, ownerId, ownedAccounts);
				await manager.query(
					`DELETE FROM "bank_transactions" bank_transaction
					USING "bank_accounts" bank_account, "bank_connections" connection
					WHERE bank_transaction."importId" = $1
						AND bank_account."id" = bank_transaction."bankAccountId"
						AND connection."id" = bank_account."bankConnectionId"
						AND connection."accountId" = $2`,
					[record.id, ownerId],
				);
				await manager.getRepository(BankImport).delete({id: record.id, accountId: ownerId});
				if (fileConnection) {
					await manager.query(
						`DELETE FROM "bank_accounts" bank_account
						USING "bank_connections" connection
						WHERE bank_account."bankConnectionId" = $1
							AND connection."id" = bank_account."bankConnectionId"
							AND connection."accountId" = $2
							AND NOT EXISTS (
								SELECT 1 FROM "bank_transactions" bank_transaction WHERE bank_transaction."bankAccountId" = bank_account."id"
							)
							AND NOT EXISTS (
								SELECT 1 FROM "bank_import_doubtful_rows" doubtful
								WHERE doubtful."bankAccountId" = bank_account."id" AND doubtful."resolution" IS NULL
							)`,
						[fileConnection.id, ownerId],
					);
					for (const account of ownedAccounts) {
						if (account.bankConnection.id !== fileConnection.id) continue;
						await this.fileAccountBalanceService.recompute(manager, ownerId, account.id);
					}
				}
			},
		);

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: []});
	}

	async findDoubtfulRows(
		ownerId: Account['id'],
		importId: BankImport['id'],
	): Promise<BankImportDoubtfulRowResponse[]> {
		const record = await this.dataSource
			.getRepository(BankImport)
			.findOne({where: {id: importId, accountId: ownerId}});
		if (!record) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: 'doubtful', resolution: IsNull()},
			order: {id: 'ASC'},
		});
		const addedSince = await findAddedSince(this.dataSource.manager, ownerId, rows);
		const candidateIds = [...new Set(rows.flatMap((doubtful) => candidateIdsOf(doubtful, addedSince)))];
		const candidates = candidateIds.length
			? await this.dataSource.getRepository(BankTransaction).find({
					select: {
						id: true,
						bankAccountId: true,
						transactionDate: true,
						bookingDate: true,
						valueDate: true,
						amount: true,
						currency: true,
						displayDescription: true,
						counterpartyName: true,
					},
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
			.sort((left, right) => (matchDay(left.row) ?? '').localeCompare(matchDay(right.row) ?? ''));
	}

	async findDecidedRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportDecidedRow[]> {
		const record = await this.dataSource
			.getRepository(BankImport)
			.findOne({where: {id: importId, accountId: ownerId}});
		if (!record) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: 'doubtful', resolution: Not(IsNull())},
			order: {id: 'ASC'},
		});
		const transactionIds = rows.flatMap(({resolvedTransactionId}) => resolvedTransactionId ?? []);
		const transactions = transactionIds.length
			? await this.dataSource.getRepository(BankTransaction).find({
					select: {
						id: true,
						transactionDate: true,
						bookingDate: true,
						valueDate: true,
						amount: true,
						currency: true,
						displayDescription: true,
						counterpartyName: true,
					},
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
			.sort((left, right) => (matchDay(left.row) ?? '').localeCompare(matchDay(right.row) ?? ''));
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
		if (!doubtful || !account?.bankConnection) throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
		const connection = account.bankConnection;
		const toFiles = connection.provider === BANK_CONNECTION_PROVIDERS.FILE;
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		const resolved = await this.write(
			ownerId,
			{
				syncedConnectionIds: [
					...(toFiles ? [] : [connection.id]),
					...recordSyncLease(owned, recordedUnderFiles),
				],
				// An imported-files account's connection, so its balance is recomputed over rows and an entered
				// balance no one else is changing; or the record's own (`lockImport`).
				...(toFiles || recordedUnderFiles ? {fileConnection: 'existing'} : {}),
			},
			async (write) => {
				const {manager, fileConnection} = write;
				const {record} = await this.lockImport(write, ownerId, owned, recordedUnderFiles);
				if (toFiles && fileConnection?.id !== connection.id) {
					throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
				}
				await refuseMovedAccounts(manager, ownerId, [account]);
				const rows = manager.getRepository(BankImportDoubtfulRow);
				const current = await rows.findOne({where: {id: doubtful.id}, lock: {mode: 'pessimistic_write'}});
				if (!current) throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
				if (current.resolution) throw new ConflictException(BANK_IMPORT_DOUBTFUL_ROW_RESOLVED);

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
					if (!candidate) throw new BadRequestException(BANK_IMPORT_NOT_A_CANDIDATE);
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
						// The owner's answer adds the row even on a day bank sync became final for since.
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
		return toSummary(
			resolved.record,
			await this.findOwnedAccounts(ownerId, resolved.record.bankAccountIds),
			await findRemovedWithImports(this.dataSource.manager, ownerId, [resolved.record.id]),
		);
	}

	async findNeverSentRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportNeverSentRow[]> {
		const record = await this.dataSource
			.getRepository(BankImport)
			.findOne({where: {id: importId, accountId: ownerId}});
		if (!record) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: In([...BANK_IMPORT_NEVER_SENT_ROW_KINDS]), resolution: IsNull()},
			order: {id: 'ASC'},
		});
		return rows
			.map(({id, kind, bankAccountId, row}) => ({
				id,
				kind: kind as BankImportNeverSentKind,
				bankAccountId,
				row: toFileRow(row),
			}))
			.sort((left, right) => (matchDay(left.row) ?? '').localeCompare(matchDay(right.row) ?? ''));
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
			where: {id: In(ids), importId: owned.id, kind: In([...BANK_IMPORT_NEVER_SENT_ROW_KINDS])},
		});
		if (found.length !== ids.length) throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
		const accounts = await this.findOwnedAccounts(
			ownerId,
			found.map(({bankAccountId}) => bankAccountId),
		);
		const accountsById = new Map(accounts.map((account) => [account.id, account]));
		if (found.some(({bankAccountId}) => !accountsById.get(bankAccountId)?.bankConnection)) {
			throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
		}
		// An owner has one imported-files connection.
		const fileConnectionId = accounts.find(
			({bankConnection}) => bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE,
		)?.bankConnection.id;
		const recordedUnderFiles = await this.isRecordedUnderFiles(ownerId, owned);
		const added = await this.write(
			ownerId,
			{
				syncedConnectionIds: [
					...accounts.flatMap(({bankConnection}) =>
						bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE ? [] : [bankConnection.id],
					),
					...recordSyncLease(owned, recordedUnderFiles),
				],
				// So a kept account's balance is recomputed over rows and an entered balance no one else is changing;
				// or the record's own (`lockImport`).
				...(fileConnectionId || recordedUnderFiles ? {fileConnection: 'existing'} : {}),
			},
			async (write) => {
				const {manager, fileConnection} = write;
				const {record} = await this.lockImport(write, ownerId, owned, recordedUnderFiles);
				if (fileConnectionId && fileConnection?.id !== fileConnectionId) {
					throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
				}
				await refuseMovedAccounts(manager, ownerId, accounts);
				const rows = manager.getRepository(BankImportDoubtfulRow);
				const current = await rows.find({
					where: {id: In(ids), importId: record.id, kind: In([...BANK_IMPORT_NEVER_SENT_ROW_KINDS])},
					order: {id: 'ASC'},
					lock: {mode: 'pessimistic_write'},
				});
				if (current.length !== ids.length) throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
				if (current.some(({resolution}) => resolution)) throw new ConflictException(BANK_IMPORT_ROW_ADDED);
				const insertedTransactionIds: string[] = [];
				for (const bankAccountId of new Set(current.map(({bankAccountId}) => bankAccountId))) {
					const account = accountsById.get(bankAccountId)!;
					const accountRows = current.filter((row) => row.bankAccountId === bankAccountId);
					const added = await this.accountHistoryWriter.addFileRows(
						write,
						{account, connection: account.bankConnection, importId: record.id},
						async ({insert}) => {
							for (const row of accountRows) {
								// One row per insert, so each never-sent row records the transaction it became.
								const [transactionId] = await insert([toTransactionInput(row.row, account.currency)], {
									statementNumbering: importNumbering(record),
								});
								if (row.ownerEdits) {
									await this.persistence.applyOwnerEdits(
										manager.getRepository(BankTransaction),
										ownerId,
										transactionId,
										row.ownerEdits,
										account.bankConnection.aspspName,
									);
								}
								await manager.query(
									`UPDATE "bank_import_doubtful_rows" doubtful
									SET "resolution" = 'new', "resolvedTransactionId" = $2, "updatedAt" = now()
									FROM "bank_imports" bank_import
									WHERE doubtful."id" = $1
										AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $3`,
									[row.id, transactionId, ownerId],
								);
							}
						},
						// Never-sent rows are on final days: the owner chose to add them all the same.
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
		return toSummary(
			added.record,
			await this.findOwnedAccounts(ownerId, added.record.bankAccountIds),
			await findRemovedWithImports(this.dataSource.manager, ownerId, [added.record.id]),
		);
	}

	private async parseDrop(
		ownerId: Account['id'],
		files: readonly Buffer[],
		bankId: string | null,
	): Promise<{
		statements: NormalizedStatement[];
		evidenceFiles: ReadonlyMap<NormalizedStatement, number>;
		kinds: Map<string, FileKind>;
		learnedBanks: ReadonlyMap<string, string>;
		headerlessLayouts: ReadonlySet<string>;
	}> {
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
				// Counted by code and the layout a near miss names; never anything of the file.
				this.logger.log(`Bank import refused: ${outcome.code}${outcome.layout ? ` (${outcome.layout})` : ''}`);
				await recordLayoutMisses(this.dataSource.manager, ownerId, bankId, [
					{outcome: 'refused', refusalCode: outcome.code},
				]);
				throw new BankImportRefusalException(outcome.code, index + 1, undefined, outcome.layout);
			}
			const {formats, layouts} = outcome.result;
			for (const format of formats.filter((format) => format !== 'csv'))
				kinds.set(format, {format, layout: null});
			for (const layout of layouts) kinds.set(`csv:${layout}`, {format: 'csv', layout});
			for (const statement of outcome.result.statements) {
				// A statement dropped twice in one go (an archive and its own files) is the same statement, also when only
				// one copy states its bank's BIC. Copies naming two BICs for an id that is no IBAN are two banks'
				// statements, which `groupByAccount` refuses.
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
				if (rows > MAX_ROWS_PER_DROP) throw new BankImportRefusalException('too_many_rows', index + 1);
				statements.push(statement);
			}
		}
		return {statements, evidenceFiles, kinds, learnedBanks, headerlessLayouts};
	}

	private async findRoutedTargets(
		ownerId: Account['id'],
		accountRows: readonly AccountRows[],
		accountChoices: AccountChoices,
		headerlessLayouts: ReadonlySet<string>,
	): Promise<Target[]> {
		const syncedAccounts = accountRows.some((rows) => rows.iban || rows.bank || bankCodeAndAccount(rows))
			? await this.dataSource.getRepository(BankAccount).find({
					where: {bankConnection: {accountId: ownerId, provider: Not(BANK_CONNECTION_PROVIDERS.FILE)}},
					relations: {bankConnection: true},
					order: {id: 'ASC'},
				})
			: [];
		const holders = accountRows.map((rows) => {
			const parts = bankCodeAndAccount(rows);
			return parts
				? syncedAccounts.filter(({iban, currency}) => currency === rows.currency && ibanHolds(iban, parts))
				: [];
		});
		const banks = askedBanks(accountRows, holders.map(holdersBank));
		const keys = accountRows.map(({currency}, index) =>
			banks[index] ? accountChoiceKey(banks[index], currency) : null,
		);
		for (const key of accountChoices.keys()) {
			if (!keys.includes(key)) throw new BankImportRefusalException('target_account_mismatch');
		}
		let loadedFileAccounts: Promise<FileAccounts> | undefined;
		const fileAccountsOnce = () =>
			(loadedFileAccounts ??= this.loadFileAccounts(
				ownerId,
				accountRows.map(({currency}) => currency),
			));
		const routed: Array<RoutedTarget | null> = [];
		const ambiguous: Array<{index: number; matches: BankAccount[]}> = [];
		const fittingByIndex = new Map<number, BankAccount[]>();
		// Another bank's export of the same columns reads with such a layout, so only the owner places its rows.
		const askOwner = accountRows.map(
			(rows, index) => !accountChoices.has(keys[index] ?? '') && readByHeaderlessLayout(rows, headerlessLayouts),
		);
		for (const [index, rows] of accountRows.entries()) {
			const choice = keys[index] === null ? undefined : accountChoices.get(keys[index]);
			if (choice !== undefined) {
				routed.push({target: await this.findChosenTarget(ownerId, choice, rows, banks[index]!), check: null});
				continue;
			}
			const {iban, bank, currency} = rows;
			const fitting =
				iban || bank
					? syncedAccounts.filter(
							(account) =>
								account.currency === currency &&
								(iban
									? normalizeStoredIban(account.iban) === iban ||
										verifyIbanAgainstIdentificationHash(account.identificationHash, iban, currency)
									: bankNameKey(account.bankConnection.aspspName) === bankNameKey(bank!)),
						)
					: holders[index];
			// Without an IBAN, an account bank sync no longer reports (closed, or left out of the consent) fits only when
			// no active one does, so it cannot make the statement of an active account ambiguous.
			const active = iban ? [] : fitting.filter(({isActive}) => isActive);
			const matches = active.length > 0 ? active : fitting;
			if (matches.length > 1 && askOwner[index]) {
				// Asked about with these and every active account in its currency, as nothing shows it is this bank's.
				fittingByIndex.set(index, matches);
				routed.push({target: {kind: 'file'}, check: null});
			} else if (matches.length > 1) {
				ambiguous.push({index, matches});
				routed.push(null);
			} else if (iban && rows.learnedBank) {
				// The IBAN came from a column or line the model chose, so the account it names, synced or imported,
				// must hold the rows the saved layout read, as an account found by bank alone must.
				const account = matches[0] ?? (await fileAccountsOnce()).find(rows).account;
				routed.push({
					target: matches[0]
						? {kind: 'synced', account: matches[0], confirmed: true}
						: {kind: 'file', ...(account ? {account} : {})},
					check: account ? learnedPart(rows) : null,
				});
			} else {
				// A file that names no account names none, so only the owner's choice confirms it.
				routed.push({
					target:
						matches.length === 1 ? {kind: 'synced', account: matches[0], confirmed: !bank} : {kind: 'file'},
					check: !iban && matches.length === 1 ? rows : null,
				});
			}
		}

		// Read without the sync lock: this only decides whether to ask the owner, and the ladder runs again under it.
		const unconfirmed: number[] = [];
		for (const [index, entry] of routed.entries()) {
			if (entry && askOwner[index]) {
				unconfirmed.push(index);
				continue;
			}
			if (!entry?.check || !entry.target.account) continue;
			if (await this.isTargetConfirmed(ownerId, entry.target.account, entry.check)) continue;
			// The owner already said such a statement is not the account its IBAN or account number found: it goes where
			// that answer put it, once that account's rows confirm it.
			const rows = accountRows[index];
			const bank = banks[index];
			const answered = !rows.bank && bank && (await fileAccountsOnce()).find(newAccountRows(rows, bank)).account;
			if (answered && (await this.isTargetConfirmed(ownerId, answered, entry.check))) {
				routed[index] = {target: {kind: 'file', account: answered}, check: null};
				continue;
			}
			unconfirmed.push(index);
		}
		if (ambiguous.length === 0 && unconfirmed.length === 0) return routed.map((entry) => entry!.target);

		const questions: Array<{index: number; candidates: BankAccount[]}> = ambiguous.map(({index, matches}) => ({
			index,
			candidates: matches,
		}));
		if (unconfirmed.length > 0) {
			const ownedAccounts = await this.dataSource.getRepository(BankAccount).find({
				where: {bankConnection: {accountId: ownerId}},
				relations: {bankConnection: true},
				order: {id: 'ASC'},
			});
			for (const index of unconfirmed) {
				// Only a statement of a headerless layout may be asked about with no account routed to yet.
				const routedTo = routed[index]!.target.account;
				const first = routedTo ? [routedTo] : (fittingByIndex.get(index) ?? []);
				questions.push({
					index,
					candidates: [
						...first,
						...ownedAccounts.filter(
							({id, currency, isActive}) =>
								isActive &&
								!first.some((account) => account.id === id) &&
								currency === accountRows[index].currency,
						),
					],
				});
			}
		}
		const asked = questions
			.filter(({index}) => banks[index])
			.sort((left, right) => left.index - right.index)
			.map(({index, candidates}) => ({
				rows: accountRows[index],
				bank: banks[index]!,
				candidates,
				layoutPreview: askOwner[index] ? headerlessLayoutPreview(accountRows[index], headerlessLayouts) : null,
			}));
		// `new` goes to the imported-files account of the bank and currency once it exists, so it is offered as itself.
		const known = await fileAccountsOnce();
		const newAccounts = asked.map(({rows, bank}) => known.find(newAccountRows(rows, bank)).account);
		throw new BankImportRefusalException(
			ambiguous.length > 0 ? 'ambiguous_target_account' : 'target_account_unconfirmed',
			null,
			asked.map(({rows, bank, candidates, layoutPreview}, askedIndex) => {
				const fileAccount = newAccounts[askedIndex];
				const unlisted = fileAccount && !candidates.some(({id}) => id === fileAccount.id);
				return {
					bank,
					currency: rows.currency,
					candidates: (unlisted ? [...candidates, fileAccount] : candidates).map(toAccountCandidate),
					newAccount: !fileAccount,
					layoutPreview,
				};
			}) satisfies BankImportAccountQuestion[],
		);
	}

	private async findChosenTarget(
		ownerId: Account['id'],
		choice: string,
		rows: AccountRows,
		bank: string,
	): Promise<Target> {
		// `new` for a statement whose IBAN a saved layout read: the owner says that IBAN is not its account.
		if (choice === ACCOUNT_CHOICE_NEW) return rows.iban ? {kind: 'file', bank} : {kind: 'file'};
		const [account] = await this.findOwnedAccounts(ownerId, [choice]);
		if (!account?.bankConnection || account.currency !== rows.currency) {
			throw new BankImportRefusalException('target_account_mismatch');
		}
		// Nothing in the statement confirms the account chosen; the owner's choice does.
		return account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE
			? {kind: 'file', account}
			: {kind: 'synced', account, confirmed: true};
	}

	/**
	 * With fewer than `UNCONFIRMED_TARGET_MIN_OVERLAP_ROWS` rows within the stored dates there is too little to compare,
	 * so the statement is confirmed. A doubtful row is no match. A statement named by a bank code and account number
	 * carries the bank's references in its own numbering, so its ladder is the reference fallback the import then runs.
	 */
	private async isTargetConfirmed(ownerId: Account['id'], account: BankAccount, rows: AccountRows): Promise<boolean> {
		const range = (await this.dataSource
			.getRepository(BankTransaction)
			.createQueryBuilder('transaction')
			.innerJoin('transaction.bankAccount', 'bankAccount')
			.innerJoin('bankAccount.bankConnection', 'connection')
			.select(
				`to_char(MIN(COALESCE("transaction"."bookingDate", "transaction"."valueDate")), 'YYYY-MM-DD')`,
				'from',
			)
			.addSelect(
				`to_char(MAX(COALESCE("transaction"."bookingDate", "transaction"."valueDate")), 'YYYY-MM-DD')`,
				'to',
			)
			.where('transaction.bankAccountId = :bankAccountId', {bankAccountId: account.id})
			.andWhere('connection.accountId = :ownerId', {ownerId})
			.getRawOne<{from: string | null; to: string | null}>()) ?? {from: null, to: null};
		if (!range.from || !range.to) return true;
		const {from, to} = range;
		// `byFormat` is in `FORMAT_ORDER`, so keeping only a strictly larger overlap breaks ties to the earlier format.
		let largest: {rows: NormalizedRow[]; inRange: number[]} | null = null;
		for (const {rows: formatRows} of rows.byFormat) {
			const inRange = formatRows.flatMap((row, index) => {
				const day = matchDay(row);
				return day && day >= from && day <= to ? [index] : [];
			});
			if (inRange.length > (largest?.inRange.length ?? 0)) largest = {rows: formatRows, inRange};
		}
		if (!largest || largest.inRange.length < UNCONFIRMED_TARGET_MIN_OVERLAP_ROWS) return true;
		const incoming = largest.rows.map(toMatchRow);
		const candidates = await this.findMatchCandidates(this.dataSource.manager, ownerId, account.id, largest.rows);
		const outcomes = bankCodeAndAccount(rows)
			? matchWithReferenceFallback(incoming, candidates, {pairLookAlikeGroups: true}).outcomes
			: matchTransactions(incoming, candidates);
		const matched = largest.inRange.filter((index) => outcomes[index].kind === 'matched').length;
		const {numerator, denominator} = UNCONFIRMED_TARGET_MIN_MATCH_SHARE;
		return matched * denominator >= largest.inRange.length * numerator;
	}

	private async findNamedTarget(
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		accountRows: readonly AccountRows[],
	): Promise<Target> {
		const [account] = await this.findOwnedAccounts(ownerId, [bankAccountId]);
		if (!account?.bankConnection || accountRows.length !== 1 || accountRows[0].currency !== account.currency) {
			throw new BankImportRefusalException('target_account_mismatch');
		}
		const {iban, bank, currency} = accountRows[0];
		if (account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE) {
			// A file that names no account fits any account in its currency.
			if (
				!bank &&
				(await this.loadFileAccounts(ownerId, [currency])).find(accountRows[0]).account?.id !== account.id
			) {
				throw new BankImportRefusalException('target_account_mismatch');
			}
			return {kind: 'file', account};
		}
		if (iban && contradictsAccount(account, iban, currency)) {
			throw new BankImportRefusalException('target_account_mismatch');
		}
		return {kind: 'synced', account, confirmed: true};
	}

	private async write<T>(
		ownerId: Account['id'],
		locks: AccountHistoryWriteLocks,
		work: (write: AccountHistoryWrite) => Promise<T>,
	): Promise<T> {
		try {
			return await this.accountHistoryWriter.write(ownerId, locks, work);
		} catch (error) {
			if (error instanceof AccountHistoryWriteBusyError) throw new BankImportRefusalException('account_busy');
			throw error;
		}
	}

	/**
	 * Synced accounts are read again under their sync lock; imported-files accounts are found or created under the locked
	 * imported-files connection.
	 */
	private async resolveTargets(
		manager: EntityManager,
		ownerId: Account['id'],
		accountRows: readonly AccountRows[],
		targets: readonly Target[],
		fileConnection: BankConnection | null,
	): Promise<ImportedAccount[]> {
		const accounts: ImportedAccount[] = [];
		const fileAccounts = await FileAccounts.load(
			manager,
			ownerId,
			fileConnection?.id ?? null,
			targets.flatMap((target, index) =>
				target.kind === 'file' && !target.account ? [accountRows[index].currency] : [],
			),
		);
		for (const [index, target] of targets.entries()) {
			if (target.kind === 'file' && target.account) {
				const account = await manager.getRepository(BankAccount).findOne({
					where: {id: target.account.id, bankConnection: {id: fileConnection!.id, accountId: ownerId}},
				});
				// Only an import or connection removal committing before the lock was taken gets here.
				if (!account) throw new ConflictException(BANK_IMPORT_NOT_SAVED);
				accounts.push({account, connection: fileConnection!, created: false});
				continue;
			}
			if (target.kind === 'file') {
				const rows = target.bank ? withoutAccount(accountRows[index], target.bank) : accountRows[index];
				accounts.push(await this.findOrCreateFileAccount(manager, fileConnection!, fileAccounts, rows));
				continue;
			}
			const account = await manager.getRepository(BankAccount).findOne({
				where: {
					id: target.account.id,
					bankConnection: {id: target.account.bankConnection.id, accountId: ownerId},
				},
				relations: {bankConnection: true},
			});
			// Only a removal committing before the lock was taken gets here.
			if (!account?.bankConnection) throw new ConflictException(BANK_IMPORT_NOT_SAVED);
			accounts.push({account, connection: account.bankConnection, created: false});
		}
		return accounts;
	}

	private loadFileAccounts(ownerId: Account['id'], currencies: readonly string[]): Promise<FileAccounts> {
		return FileAccounts.load(this.dataSource.manager, ownerId, null, currencies);
	}

	private async findOrCreateFileAccount(
		manager: EntityManager,
		connection: BankConnection,
		fileAccounts: FileAccounts,
		rows: AccountRows,
	): Promise<ImportedAccount> {
		const bankAccounts = manager.getRepository(BankAccount);
		const {account: existing, identity} = fileAccounts.find(rows);
		if (existing) return {account: existing, connection, created: false};
		const account = await bankAccounts.save(
			bankAccounts.create({
				bankConnection: {id: connection.id},
				providerAccountId: identity.providerAccountId,
				identificationHash: `${FILE_IDENTIFICATION_PREFIX}${createHash('sha256').update(identity.hashSeed).digest('hex')}`,
				iban: rows.iban,
				name: identity.name,
				currency: rows.currency,
				isActive: true,
			}),
		);
		fileAccounts.add(account);
		return {account, connection, created: true};
	}

	private async findMatchCandidates(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		rows: readonly NormalizedRow[],
		numbering: string | null = null,
	): Promise<MatchExistingRow[]> {
		const window = matchWindow(rows);
		if (!window) return [];
		const existing = await manager.getRepository(BankTransaction).find({
			select: {
				id: true,
				amount: true,
				currency: true,
				bookingDate: true,
				valueDate: true,
				balanceAfterAmount: true,
				entryReference: true,
				counterpartyName: true,
				description: true,
				transactionDate: true,
				createdAt: true,
				importId: true,
				statementNumbering: true,
			},
			where: window.where.map((dates) => ({
				bankAccountId,
				bankAccount: {bankConnection: {accountId: ownerId}},
				...dates,
			})),
			order: {createdAt: 'ASC', id: 'ASC'},
		});
		// `createdAt` reads back to the millisecond, losing the microsecond stamps that order the rows one write stored
		// (`insertImportedTransactions`), so the ladder takes the database's order as each row's rank.
		return existing
			.map((row, rank) => ({...row, createdAt: new Date(rank)}))
			.filter(window.contains)
			.map((row) => toMatchCandidate(row, numbering));
	}

	private async resolveImportedRowQuestion(
		manager: EntityManager,
		ownerId: Account['id'],
		record: BankImport,
		question: BankImportDoubtfulRow,
		request: ResolveBankImportDoubtfulRowRequest,
	): Promise<void> {
		const transactions = manager.getRepository(BankTransaction);
		// Only a row the import still owns is ever removed; a row bank sync took over is the bank's.
		// Locked, so an edit saved on it meanwhile either lands before its choices move or finds it gone.
		const imported = await transactions.findOne({
			where: {id: question.importedTransactionId!, bankAccountId: question.bankAccountId, importId: record.id},
			lock: {mode: 'pessimistic_write'},
		});
		if (!imported) throw new NotFoundException(BANK_IMPORT_DOUBTFUL_ROW_NOT_FOUND);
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
			if (!candidate) throw new BadRequestException(BANK_IMPORT_NOT_A_CANDIDATE);
			// Each choice moves only where the synced row has none at the moment of the write, so an owner's choice
			// saved on it meanwhile is kept.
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
				candidate.bankAccount?.bankConnection?.aspspName,
			);
			resolvedTransactionId = candidate.id;
			record.rowsAdded -= 1;
			record.rowsAlreadyPresent += 1;
		}
		record.rowsDoubtful -= 1;
		// The question keeps its answer; it stops pointing at the imported row before that row goes.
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

	private async findOwnedImport(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImport> {
		const record = await this.dataSource
			.getRepository(BankImport)
			.findOne({where: {id: importId, accountId: ownerId}});
		if (!record) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
		return record;
	}

	/**
	 * Whether the import is recorded under the owner's imported-files connection, which its write then asks the writer
	 * to lock, so only the writer takes that lock.
	 */
	private async isRecordedUnderFiles(ownerId: Account['id'], owned: BankImport): Promise<boolean> {
		return this.dataSource.getRepository(BankConnection).exists({
			where: {id: owned.bankConnectionId, accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
		});
	}

	/**
	 * Locks the import's connection, then the import record: the same order as an import and connection removal. A
	 * record under the imported-files connection has that lock from the writer (`fileConnection`), which takes it for
	 * the write; one under a synced connection locks that connection here.
	 */
	private async lockImport(
		{manager, fileConnection}: AccountHistoryWrite,
		ownerId: Account['id'],
		owned: BankImport,
		recordedUnderFiles: boolean,
	): Promise<{record: BankImport}> {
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
		if (!connection || !record) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
		return {record};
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

/**
 * A re-dropped file's answer `new` may have stored the very payment a held-out question is about. Rows of the
 * question's own import are other payments of the same file.
 */
async function findAddedSince(
	manager: EntityManager,
	ownerId: Account['id'],
	doubtfulRows: readonly BankImportDoubtfulRow[],
): Promise<Map<BankImportDoubtfulRow['id'], string[]>> {
	const heldOut = doubtfulRows.filter(({importedTransactionId}) => !importedTransactionId);
	if (!heldOut.length) return new Map();
	const found: Array<{doubtfulId: string; transactionId: string}> = await manager.query(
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
		JOIN "bank_accounts" bank_account ON bank_account."id" = bank_transaction."bankAccountId"
		JOIN "bank_connections" connection
			ON connection."id" = bank_account."bankConnectionId" AND connection."accountId" = $2
		WHERE doubtful."id" = ANY($1::uuid[])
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

/**
 * The sync lease of the synced connection the import is recorded under, which a write to it takes as imports do: a
 * drop into a synced and an imported-files account is recorded under the synced connection, which may then be none of
 * the write's accounts' (an account its bank's removal kept, or one an authorization took back to another bank).
 */
function recordSyncLease(owned: BankImport, recordedUnderFiles: boolean): BankConnection['id'][] {
	return recordedUnderFiles ? [] : [owned.bankConnectionId];
}

/**
 * Refuses a write as busy when a removal or an authorization moved any of its accounts to another connection after
 * the write read them: that change committed before the locks were free, so the locks the write took, chosen by the
 * accounts' old connections, are not theirs. The client retries, and the retry asks for the right locks.
 */
async function refuseMovedAccounts(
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
	if (moved > 0) throw new BankImportRefusalException('account_busy');
}

function accountIdentifier(statement: NormalizedStatement): [kind: 'iban' | 'other' | 'bank', identifier: string] {
	if (statement.accountIban) return ['iban', statement.accountIban];
	if (statement.accountOtherId) return ['other', statement.accountOtherId];
	return ['bank', statement.bank as string];
}

function contradictsAccount(
	account: Pick<BankAccount, 'iban' | 'identificationHash'>,
	iban: string,
	currency: string,
): boolean {
	const storedIban = normalizeStoredIban(account.iban);
	if (storedIban) return storedIban !== iban;
	return (
		isIbanIdentificationHash(account.identificationHash) &&
		!verifyIbanAgainstIdentificationHash(account.identificationHash, iban, currency)
	);
}

export function groupByAccount(
	statements: readonly NormalizedStatement[],
	learnedBanks: ReadonlyMap<string, string>,
	evidenceFiles: ReadonlyMap<NormalizedStatement, number>,
): AccountRows[] {
	const ordered = [...statements].sort(compareStatements);
	const groups = new Map<
		string,
		Omit<AccountRows, 'byFormat' | 'repeated' | 'gaps' | 'closingBalance'> & {
			parts: {
				format: StatementFormat;
				layout: string | null;
				learned: boolean;
				statements: NormalizedStatement[];
			}[];
		}
	>();
	for (const statement of ordered) {
		const [kind, identifier] = accountIdentifier(statement);
		const key = JSON.stringify([kind, identifier, statement.accountCurrency]);
		const group = groups.get(key) ?? {
			identifier,
			iban: statement.accountIban,
			bank: statement.accountIban || statement.accountOtherId ? null : statement.bank,
			learnedBank: null,
			bankEvidence: [],
			currency: statement.accountCurrency,
			parts: [],
		};
		const evidence = statementBankEvidence(statement, learnedBanks);
		if (evidence && !group.bankEvidence.some((known) => known.identity === evidence.identity)) {
			group.bankEvidence.push({...evidence, file: evidenceFiles.get(statement)!});
		}
		const learnedBank = (statement.layout && learnedBanks.get(statement.layout)) ?? null;
		if (statement.accountIban) group.learnedBank ??= learnedBank;
		// Exports of one bank in two CSV layouts (such as two languages) are two formats to each other.
		const part = group.parts.find(({format, layout}) => format === statement.format && layout === statement.layout);
		if (part) part.statements.push(statement);
		else {
			group.parts.push({
				format: statement.format,
				layout: statement.layout,
				learned: learnedBank !== null,
				statements: [statement],
			});
		}
		groups.set(key, group);
	}
	return [...groups.values()].map(({parts, ...account}) => {
		parts.sort(
			(left, right) =>
				FORMAT_ORDER.indexOf(left.format) - FORMAT_ORDER.indexOf(right.format) ||
				(left.layout ?? '').localeCompare(right.layout ?? ''),
		);
		const joined = parts.map(({statements: partStatements}) => joinStatements(partStatements));
		return {
			...account,
			byFormat: parts.map(({format, layout, learned}, index) => ({
				format,
				layout,
				learned,
				rows: joined[index].rows,
				newestFirst: joined[index].newestFirst,
				byStatement: parts[index].statements.map((statement) => statement.rows),
			})),
			repeated: {
				reference: sum(joined.map(({repeated}) => repeated.reference)),
				balance: sum(joined.map(({repeated}) => repeated.balance)),
				date: sum(joined.map(({repeated}) => repeated.date)),
			},
			gaps: joined.flatMap(({gaps}) => gaps),
			closingBalance: joined.reduce<StatementBalance | null>(
				(newest, {closingBalance}) =>
					closingBalance && (!newest || closingBalance.date > newest.date) ? closingBalance : newest,
				null,
			),
		};
	});
}

function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

function compareStatements(left: NormalizedStatement, right: NormalizedStatement): number {
	const leftSequence = sequenceOf(left);
	const rightSequence = sequenceOf(right);
	if (leftSequence !== rightSequence) {
		if (leftSequence === null) return 1;
		if (rightSequence === null) return -1;
		return leftSequence < rightSequence ? -1 : 1;
	}
	return firstBookingDate(left).localeCompare(firstBookingDate(right));
}

function sequenceOf(statement: NormalizedStatement): bigint | null {
	return statement.sequenceNumber && /^\d+$/.test(statement.sequenceNumber) ? BigInt(statement.sequenceNumber) : null;
}

function firstBookingDate(statement: NormalizedStatement): string {
	return statement.rows.find(({bookingDate}) => bookingDate)?.bookingDate ?? '9999-12-31';
}

function toTransactionInput(row: NormalizedRow, accountCurrency: string): BankTransactionInput {
	// Balances and the balance trend go by booking date, so an entry without one takes its value date, else its
	// transaction date, and says so, as bank sync does.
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

/**
 * Of these imports, the imported-files accounts each would leave empty, as `<import id>:<account id>`: removing it
 * removes them too (`remove`), since every row they hold, and every open question about one, is that import's.
 */
async function findRemovedWithImports(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly BankImport['id'][],
): Promise<Set<string>> {
	if (importIds.length === 0) return new Set();
	const rows: Array<{importId: string; bankAccountId: string}> = await manager.query(
		`SELECT DISTINCT bank_import."id" AS "importId", bank_account."id" AS "bankAccountId"
		FROM "bank_imports" bank_import
		CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") named("id")
		JOIN "bank_accounts" bank_account ON bank_account."id" = named."id"
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			AND connection."accountId" = $1 AND connection."provider" = $3
		WHERE bank_import."accountId" = $1 AND bank_import."id" = ANY($2::uuid[])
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
	// Imports recorded before an account was recorded once per drop can name it twice.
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

type AccountStatements = ImportedAccount & {rows: AccountRows};

/**
 * Evidence of two banks of the same kind for an id that is no IBAN means the same id at two banks, which Wisp cannot
 * tell apart.
 */
function refuseBankConflicts(
	statementsByAccount: ReadonlyArray<{bankIdentity: BankIdentity | null; fromFiles: boolean; rows: AccountRows}>,
): void {
	const local = statementsByAccount.filter(({rows}) => !rows.iban && !rows.bank);
	for (const {bankIdentity, fromFiles, rows} of local) {
		if (!fromFiles) continue;
		const conflict = rows.bankEvidence.find(({identity}) => differentBanks(bankIdentity, identity));
		if (conflict) throw new BankImportRefusalException('account_bank_conflict', conflict.file);
	}
	for (const {rows} of local) {
		const conflict = rows.bankEvidence.find(({identity}, index) =>
			rows.bankEvidence.slice(0, index).some((known) => differentBanks(known.identity, identity)),
		);
		if (conflict) throw new BankImportRefusalException('account_bank_conflict', conflict.file);
	}
}

/**
 * A bank once given stays while the account has rows; it goes with the account when removing an import leaves it
 * none. An account kept from a bank connection (its bank's hash, not a file one) keeps its connection's bank.
 */
async function recordBankIdentities(
	manager: EntityManager,
	ownerId: Account['id'],
	statementsByAccount: readonly AccountStatements[],
): Promise<void> {
	const evidence = new Map<BankAccount['id'], BankIdentity>();
	const names = new Map<BankIdentity, string | null>();
	for (const {account, rows} of statementsByAccount) {
		if (account.bankIdentity || !account.identificationHash.startsWith(FILE_IDENTIFICATION_PREFIX)) continue;
		for (const {identity, name} of rows.bankEvidence) {
			evidence.set(account.id, strongerBankIdentity(evidence.get(account.id) ?? null, identity)!);
			if (!names.has(identity)) names.set(identity, name);
		}
	}
	for (const [accountId, identity] of evidence) {
		await manager.query(
			`UPDATE "bank_accounts" SET "bankIdentity" = $3, "bankName" = $5
			WHERE "id" = $1
				AND "bankConnectionId" IN (SELECT "id" FROM "bank_connections" WHERE "accountId" = $2 AND "provider" = $4)`,
			[accountId, ownerId, identity, BANK_CONNECTION_PROVIDERS.FILE, names.get(identity) ?? null],
		);
	}
	// Two statement groups of the drop can hold two copies of one account.
	for (const {account} of statementsByAccount) {
		account.bankIdentity = evidence.get(account.id) ?? account.bankIdentity;
		account.bankName = evidence.has(account.id) ? (names.get(evidence.get(account.id)!) ?? null) : account.bankName;
	}
}

/** Read once for a whole drop: one drop can reach hundreds of the owner's imported-files accounts. */
class FileAccounts {
	private readonly byKey = new Map<string, BankAccount>();
	private readonly byBank = new Map<string, BankAccount>();

	private constructor(accounts: readonly BankAccount[]) {
		for (const account of accounts) this.add(account);
		// An account without an IBAN whose bank is known (set by the owner, or named by its statements) is that bank's
		// account of its currency too, after one made for the bank's files.
		for (const account of accounts) {
			const bank = account.iban ? null : identityBankName(account.bankIdentity);
			const ofBank = bank === null ? null : bankKey(account.currency, bank);
			if (ofBank && !this.byBank.has(ofBank)) this.byBank.set(ofBank, account);
		}
	}

	static async load(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'] | null,
		currencies: readonly string[],
	): Promise<FileAccounts> {
		if (currencies.length === 0) return new FileAccounts([]);
		const accounts = await manager.getRepository(BankAccount).find({
			where: {
				bankConnection: {
					...(connectionId ? {id: connectionId} : {}),
					accountId: ownerId,
					provider: BANK_CONNECTION_PROVIDERS.FILE,
				},
				currency: In([...new Set(currencies)]),
			},
			relations: {bankConnection: true},
			order: {id: 'ASC'},
		});
		return new FileAccounts(accounts);
	}

	find(rows: AccountRows): {account: BankAccount | null; identity: FileAccountIdentity} {
		const identity = fileAccountIdentity(rows);
		const exact = this.byKey.get(accountKey(rows.currency, identity.providerAccountId));
		const ofBank = rows.bank ? this.byBank.get(bankKey(rows.currency, rows.bank)) : undefined;
		return {account: exact ?? ofBank ?? null, identity};
	}

	add(account: BankAccount): void {
		const key = accountKey(account.currency, account.providerAccountId);
		if (!this.byKey.has(key)) this.byKey.set(key, account);
		const bank = fileAccountBank(account.providerAccountId, account.currency);
		const ofBank = bank === null ? null : bankKey(account.currency, bank);
		if (ofBank && !this.byBank.has(ofBank)) this.byBank.set(ofBank, account);
	}
}

function accountKey(currency: string, providerAccountId: string): string {
	return `${currency}:${providerAccountId}`;
}

function bankKey(currency: string, bank: string): string {
	return `${currency}:${bankNameKey(bank)}`;
}

function statementBankEvidence(
	{format, layout, servicerBic}: NormalizedStatement,
	learnedBanks: ReadonlyMap<string, string>,
): {identity: BankIdentity; name: string | null} | null {
	const bank = formatBank(format, layout, learnedBanks);
	if (bank) {
		const {bankIdentity, bankName} = namedBank(bank);
		return {identity: bankIdentity, name: bankName};
	}
	return servicerBic ? {identity: bicBankIdentity(servicerBic), name: null} : null;
}

function formatBank(
	format: StatementFormat,
	layout: string | null,
	learnedBanks: ReadonlyMap<string, string>,
): string | undefined {
	return (
		FORMAT_BANKS[format] ??
		(layout ? (CSV_LAYOUTS.find(({id}) => id === layout)?.bank ?? learnedBanks.get(layout)) : undefined)
	);
}

/**
 * How a target's incoming rows are matched with its stored ones. `confirmed`: a synced account the statement or the
 * owner named; without the bank's references a row of another account's statement could pass for a stored payment
 * of the same amount and day, so only then may references be set aside. `betweenFiles`: an imported-files account
 * found by the IBAN a built-in reader read holds only that account's files, so another format's numbering may be
 * set aside there too, after fewer probed rows. `plain` otherwise.
 */
function matchingOf(target: Target, rows: AccountRows): 'confirmed' | 'betweenFiles' | 'plain' {
	if (target.kind === 'synced') return target.confirmed ? 'confirmed' : 'plain';
	return !target.bank && !!rows.iban && !rows.learnedBank ? 'betweenFiles' : 'plain';
}

function matchRows(
	incoming: Parameters<typeof matchTransactions>[0],
	candidates: readonly MatchExistingRow[],
	matching: ReturnType<typeof matchingOf>,
): {outcomes: MatchOutcome[]; referencesSetAside: boolean} {
	if (matching === 'confirmed') return matchWithReferenceFallback(incoming, candidates, {pairLookAlikeGroups: true});
	if (matching === 'betweenFiles')
		return matchWithReferenceFallback(incoming, candidates, {
			pairLookAlikeGroups: true,
			minProbedRows: REFERENCE_FALLBACK_MIN_PROBED_ROWS_BETWEEN_FILES,
		});
	return {outcomes: matchTransactions(incoming, candidates), referencesSetAside: false};
}

type AccountStatement = {target: Target; rows: AccountRows};

type StoredMatchRow = Pick<
	BankTransaction,
	| 'id'
	| 'createdAt'
	| 'amount'
	| 'currency'
	| 'bookingDate'
	| 'valueDate'
	| 'balanceAfterAmount'
	| 'entryReference'
	| 'counterpartyName'
	| 'description'
	| 'importId'
	| 'statementNumbering'
>;

/**
 * Each format numbers its rows in a scheme of its own, so whether the bank's references are set aside is decided per
 * format.
 */
async function matchOnAccount(
	statements: readonly AccountStatement[],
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
	for (const {target, rows: accountRows} of statements) {
		const matching = matchingOf(target, accountRows);
		for (const part of accountRows.byFormat) {
			const numbering = statementNumbering(part.format, part.layout);
			const candidates = await findCandidates(part.rows, matching === 'betweenFiles' ? numbering : null);
			const ladder = matchRows(part.rows.map(toMatchRow), candidates, matching);
			const outcomes = decideOnFinalDays(part.rows, ladder.outcomes, finalDays);
			const added = new Set(part.rows.filter((_, index) => outcomes[index].kind === 'new'));
			// Stored newest first, so the transaction list shows a day's rows in that order.
			const newRows = part.newestFirst.filter((row) => added.has(row));
			await record({...part, numbering}, outcomes, newRows, ladder.referencesSetAside);
		}
	}
}

const PREVIEWED_IMPORT_ID = 'preview';
/** Later than any rank `findMatchCandidates` gives a stored row, as rows a write adds are stamped after stored ones. */
const PREVIEWED_FIRST_RANK = 8.64e15;

/**
 * The import's counts for the statements reaching one account, written nowhere: `findStored` gives the account's stored
 * rows, and the rows each part would add are held in memory for the parts after it. Each row is stamped just before
 * the row added before it, as `insertImportedTransactions` stamps rows, so the ladder meets them in the stored order.
 */
async function previewCounts(
	statements: readonly AccountStatement[],
	finalDays: FinalSyncDays | null,
	findStored: (
		rows: readonly NormalizedRow[],
		numbering: string | null,
	) => Promise<MatchExistingRow[]> | MatchExistingRow[],
): Promise<BankImportPreviewCounts> {
	const added: Array<StoredMatchRow & Pick<BankTransaction, 'transactionDate'>> = [];
	const counts: LadderCounts = {
		rowsAdded: 0,
		rowsMatchedByReference: sum(statements.map(({rows}) => rows.repeated.reference)),
		rowsMatchedByBalance: sum(statements.map(({rows}) => rows.repeated.balance)),
		rowsMatchedByDate: sum(statements.map(({rows}) => rows.repeated.date)),
		rowsDoubtful: 0,
		rowsNotInBank: 0,
	};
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
		rowsAlreadyPresent: counts.rowsMatchedByReference + counts.rowsMatchedByBalance + counts.rowsMatchedByDate,
		rowsDoubtful: counts.rowsDoubtful,
		rowsNotInBank: counts.rowsNotInBank,
	};
}

type MatchWindow = {
	where: Array<Partial<Record<'bookingDate' | 'valueDate' | 'transactionDate', FindOperator<string>>>>;
	contains: (row: Pick<BankTransaction, 'bookingDate' | 'valueDate' | 'transactionDate'>) => boolean;
};

/** The days PostgreSQL's `date` and a `YYYY-MM-DD` string both hold. */
const FIRST_DAY = '0001-01-01';
const LAST_DAY = '9999-12-31';

/**
 * `contains` decides membership, for rows read from the database and rows held in memory alike; `where` only narrows
 * the read to rows with any date within the bounds.
 */
function matchWindow(rows: readonly NormalizedRow[]): MatchWindow | null {
	const days = rows.flatMap((row) => matchDay(row) ?? []).sort();
	if (days.length === 0) return null;
	const shifted = addDays(days[0], -MATCH_WINDOW_DAYS);
	const from = /^\d{4}-/.test(shifted) && shifted > FIRST_DAY ? shifted : FIRST_DAY;
	const later = addDays(days.at(-1)!, MATCH_WINDOW_DAYS);
	const to = /^\d{4}-/.test(later) && later < LAST_DAY ? later : LAST_DAY;
	return {
		where: [{bookingDate: Between(from, to)}, {valueDate: Between(from, to)}, {transactionDate: Between(from, to)}],
		contains: ({bookingDate, valueDate, transactionDate}) => {
			const day = bookingDate ?? valueDate ?? transactionDate;
			return day !== null && day >= from && day <= to;
		},
	};
}

/** A row stored before numberings were recorded counts as the file rows' numbering, so its reference conflicts. */
function toMatchCandidate(row: StoredMatchRow, numbering: string | null): MatchExistingRow {
	return {
		id: row.id,
		createdAt: row.createdAt,
		text: matchText(row.counterpartyName, row.description),
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfterAmount,
		reference: row.entryReference,
		source: row.importId,
		sameNumbering:
			row.importId !== null &&
			(numbering === null || row.statementNumbering === null || row.statementNumbering === numbering),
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

function fileAccountIdentity({identifier, iban, bank, currency}: AccountRows): FileAccountIdentity {
	if (bank) {
		return {
			providerAccountId: `${FILE_BANK_ACCOUNT_PREFIX}${bank}:${currency}`,
			hashSeed: `bank:${bank}:${currency}`,
			name: `${bank} ${currency}`,
		};
	}
	return {
		providerAccountId: fileAccountProviderId(identifier, currency),
		hashSeed: `${identifier}:${currency}`,
		name: iban ? iban.replace(/(.{4})(?=.)/g, '$1 ') : identifier,
	};
}

type FileAccountIdentity = {providerAccountId: string; hashSeed: string; name: string};

const FILE_BANK_ACCOUNT_PREFIX = 'file-bank:';

function fileAccountBank(providerAccountId: string, currency: string): string | null {
	const suffix = `:${currency}`;
	return providerAccountId.startsWith(FILE_BANK_ACCOUNT_PREFIX) && providerAccountId.endsWith(suffix)
		? providerAccountId.slice(FILE_BANK_ACCOUNT_PREFIX.length, -suffix.length)
		: null;
}

function fileBankAccountOf(providerAccountId: string, bank: string, currency: string): boolean {
	const ofBank = fileAccountBank(providerAccountId, currency);
	return ofBank !== null && bankNameKey(ofBank) === bankNameKey(bank);
}

/**
 * Only when no other statement of the drop has that bank and currency: an answer under a shared one would move them all.
 */
function askedBanks(
	accountRows: readonly AccountRows[],
	holderBanks: ReadonlyArray<string | null>,
): Array<string | null> {
	const banks = accountRows.map(
		(rows, index) =>
			rows.bank ??
			(rows.learnedBank && rows.byFormat.every(({learned}) => learned) ? rows.learnedBank : null) ??
			holderBanks[index],
	);
	const key = (index: number) => banks[index] && accountChoiceKey(banks[index], accountRows[index].currency);
	// Such a statement is then refused without a question, and an earlier `new` answer is not looked up for it either:
	// the owner drops its files one at a time.
	return banks.map((bank, index) =>
		!accountRows[index].bank && accountRows.some((_, other) => other !== index && key(other) === key(index))
			? null
			: bank,
	);
}

function holdersBank(holders: readonly BankAccount[]): string | null {
	const names = new Map(holders.map(({bankConnection: {aspspName}}) => [bankNameKey(aspspName), aspspName.trim()]));
	return names.size === 1 ? [...names.values()][0] : null;
}

/**
 * The parts of an account id that is no IBAN, when it gives at least a bank code and an account number (OFX
 * `BANKID`, `BRANCHID` and `ACCTID`; an MT940 bank code and account number such as `BLZ/Kontonummer`), upper-cased;
 * null for any other statement.
 */
function bankCodeAndAccount(rows: AccountRows): string[] | null {
	if (rows.iban || rows.bank) return null;
	const parts = rows.identifier
		.toUpperCase()
		.split(/[^A-Z0-9]+/)
		.filter(Boolean);
	return parts.length >= 2 ? parts : null;
}

/**
 * Whether an IBAN's national part starts with the bank code (after the letters some countries put first) and holds
 * the other parts after it in order, each with or without leading zeros. This is how IBANs embed the national bank
 * code and account number (DE `BLZ` and `Kontonummer`, FR bank, branch and account, UK bank and sort code).
 */
function ibanHolds(iban: string | null, parts: readonly string[]): boolean {
	const normalized = normalizeStoredIban(iban);
	if (!normalized) return false;
	const pattern = parts.map((part) => `0*${part.replace(/^0+(?=.)/, '')}`).join('[A-Z0-9]*?');
	return new RegExp(`^[A-Z]*${pattern}`).test(normalized.slice(4));
}

/**
 * A saved layout that checks neither a header nor an account: it recognises a file by its columns alone, which another
 * bank's export of the same shape can share.
 */
function unnamedHeaderlessLayout(layout: CsvLayout): boolean {
	return !('header' in layout.recognize) && layout.accountIban === undefined && layout.accountIbanLine === undefined;
}

function headerlessPart({layout}: {layout: string | null}, headerlessLayouts: ReadonlySet<string>): boolean {
	return layout !== null && headerlessLayouts.has(layout);
}

function readByHeaderlessLayout(rows: AccountRows, headerlessLayouts: ReadonlySet<string>): boolean {
	return rows.byFormat.some((part) => headerlessPart(part, headerlessLayouts));
}

/**
 * What the owner checks of the files headerless layouts read before saying where their rows go: the first rows of
 * every file, so a file another bank wrote shows its misread rows too, with the count and totals of the files' rows
 * (rows two files repeat count in each, as shown).
 */
function headerlessLayoutPreview(rows: AccountRows, headerlessLayouts: ReadonlySet<string>): BankImportLayoutPreview {
	const files = rows.byFormat.flatMap((part) => (headerlessPart(part, headerlessLayouts) ? part.byStatement : []));
	return {
		...previewOfRows(files.flat(), []),
		firstRows: files
			.flatMap((fileRows) => fileRows.slice(0, PREVIEW_ROWS_PER_FILE))
			.slice(0, MAX_PREVIEW_ROWS)
			.map(previewRow),
		lastRows: [],
	};
}

/**
 * Nothing in a file only headerless layouts read names its bank, so its evidence is dropped unless the owner placed it
 * in that bank's own imported-files account.
 */
function placedEvidence(rows: AccountRows, account: BankAccount, headerlessLayouts: ReadonlySet<string>): AccountRows {
	if (
		!rows.bank ||
		!rows.byFormat.every((part) => headerlessPart(part, headerlessLayouts)) ||
		fileBankAccountOf(account.providerAccountId, rows.bank, rows.currency)
	) {
		return rows;
	}
	return {...rows, bankEvidence: []};
}

function learnedPart(rows: AccountRows): AccountRows {
	return {...rows, byFormat: rows.byFormat.filter(({learned}) => learned)};
}

function withoutAccount(rows: AccountRows, bank: string): AccountRows {
	return {...rows, identifier: bank, iban: null, bank, learnedBank: null};
}

function newAccountRows(rows: AccountRows, bank: string): AccountRows {
	return rows.iban ? withoutAccount(rows, bank) : rows;
}

function accountChoiceKey(bank: string, currency: string): string {
	return `${bank}:${currency}`;
}

function toAccountCandidate(account: BankAccount): BankImportAccountCandidate {
	return {
		bankAccountId: account.id,
		name: account.name,
		details: account.details,
		alias: account.alias,
		cashAccountType: account.cashAccountType,
		maskedIdentifier: account.maskedIdentifier,
		currency: account.currency,
		bankName: account.bankConnection.aspspName.trim(),
		imported: account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE,
	};
}

function normalizeStoredIban(iban: string | null): string | null {
	return iban ? iban.replace(/\s+/g, '').toUpperCase() : null;
}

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

export function toMatchRow(row: NormalizedRow) {
	return {
		text: matchText(row.counterpartyName, row.description),
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfter,
		reference: row.bankReference,
	};
}

function matchText(counterpartyName: string | null, description: string | null): string | null {
	return [counterpartyName, description].filter(Boolean).join(' ') || null;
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
