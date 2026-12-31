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
	BankImportPreviewOutcome,
	BankImportPreviewRow,
	BankImportSummary,
} from '@wisp/contracts';
import {BANK_IMPORT_NEVER_SENT_KINDS} from '@wisp/contracts';
import {createHash, randomUUID} from 'node:crypto';
import {DataSource, EntityManager, FindOptionsSelect, In, IsNull, Not, QueryFailedError} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {recordFirstImport} from '@modules/account/account-counts';
import {Account} from '@modules/account/account.entity';
import {isUniqueViolation} from '@modules/account/account.service';
import {endSetupWithData} from '@modules/account/first-setup';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankIdentity, accountBank, strongerBankIdentity} from '@modules/banking/bank-identity';
import {maskedIban} from '@modules/banking/bank-text/iban';
import {getBankTransactionDisplayDescription} from '@modules/banking/bank-transaction-display';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '@modules/banking/banking.utils';
import {isFileIdentificationHash} from '@modules/banking/connections/file-connection';
import {DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import type {FinalSyncDays} from '@modules/banking/sync/sync-coverage';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';
import {MatchExistingRow, matchDay, matchFor} from '@modules/banking/transactions/bank-transaction-matcher';
import {answerImportReminders} from '@modules/import-reminders/import-reminder.service';

import {BankImportRefusalError} from '../bank-import-refusal.error';
import {importRequestError} from '../bank-import-request.error';
import {MAX_ROWS_PER_DROP} from '../parsers/parse-limits';
import {NormalizedRow, NormalizedStatement, StatementFormat} from '../parsers/parse-result';
import type {CsvLayout} from '../parsers/tables/csv-layout';
import {ParseRunnerService} from '../runner/parse-runner.service';
import {BankImportLayoutService} from '../saved-layouts/bank-import-layout.service';
import {readerMisses, recordLayoutMisses} from '../saved-layouts/layout-misses';
import {AccountRows, formatBank} from './account-rows';
import {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {BankImport, type BankImportAccountLastDay} from './bank-import.entity';
import {findCandidateIds} from './doubtful-candidates';
import {summarizeImports} from './import-summary';
import {writeImport} from './import-write';
import {StoredMatchRow, findMatchCandidates, matchWindow, toMatchCandidate} from './match-candidates';
import {ImportOutcome, decideOnFinalDays} from './never-sent-rows';
import {findOwnedImport, isFileAccount} from './owned-records';
import {recordedAccounts} from './recorded-accounts';
import {toTransactionInput} from './row-conversion';
import {RepeatedRow, gapsOutsideCoverage, sum, toMatchRow} from './statement-chain';
import {statementNumbering} from './statement-numbering';
import {
	ParsedStatements,
	PlacedStatement,
	PlacementRequest,
	PreviewedStatement,
	StatementPlacementService,
} from './statement-placement.service';

export type BankImportRequest = PlacementRequest & {bankId?: string | null; importId?: BankImport['id']};

type FileKind = {format: StatementFormat; layout: string | null};

type LadderCounts = Pick<
	BankImportSummary,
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
		private readonly accountHistoryWriter: AccountHistoryWriterService,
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
		const {importId} = request;
		if (importId === undefined) return this.saveImport(ownerId, files, request);
		const saved = await this.answerRepeat(ownerId, importId);
		if (saved) return saved;
		try {
			return await this.saveImport(ownerId, files, request);
		} catch (error) {
			if (!isImportIdTaken(error)) throw error;
			const savedMeanwhile = await this.answerRepeat(ownerId, importId);
			if (!savedMeanwhile) throw importRequestError(404, 'import_not_found');
			return savedMeanwhile;
		}
	}

	private async answerRepeat(ownerId: Account['id'], id: BankImport['id']): Promise<BankImportSummary | undefined> {
		const records = await this.dataSource.getRepository(BankImport).find({where: {id, accountId: ownerId}});
		if (records.length === 0) return undefined;
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds: []});
		const [summary] = await summarizeImports(this.dataSource.manager, ownerId, records);
		return summary;
	}

	private async saveImport(
		ownerId: Account['id'],
		files: readonly Buffer[],
		request: BankImportRequest,
	): Promise<BankImportSummary> {
		const bankId = request.bankId ?? null;
		const drop = await this.parseDrop(ownerId, files, bankId);
		const {statements, kinds, learnedBanks} = drop;
		const plan = await this.placement.plan(ownerId, drop, request);
		const allRows = statements.flatMap(({rows}) => rows);
		const bookingDates = allRows.flatMap(({bookingDate}) => (bookingDate ? [bookingDate] : [])).sort();
		const rowsParsed = allRows.length;

		const result = await writeImport(this.accountHistoryWriter, ownerId, plan.locks, async (write) => {
			const {manager, fileConnection} = write;
			const placed = await this.placement.place(write, plan);
			const syncedAccount = placed.find(({connection}) => connection.provider !== BANK_CONNECTION_PROVIDERS.FILE);
			const imports = manager.getRepository(BankImport);
			const record = imports.create({
				id: request.importId ?? randomUUID(),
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
				dateFrom: bookingDates[0] ?? null,
				dateTo: bookingDates.at(-1) ?? null,
				...recordedAccounts(
					placed.map(({account, connection, created, rows}) => ({
						bankAccountId: account.id,
						created,
						isLinked: connection.provider !== BANK_CONNECTION_PROVIDERS.FILE,
						closingBalances: rows.closingBalances,
						fileDays: rows.fileDays,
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
			});
			await imports.insert(record);

			await recordFirstImport(manager, ownerId, dateInAppTimeZone(this.clock.now()));
			await endSetupWithData(manager, ownerId, this.clock.now());
			await recordBankIdentities(manager, ownerId, placed);
			await answerImportReminders(
				manager,
				placed.map(({account}) => account.id),
			);
			await recordLayoutMisses(manager, ownerId, bankId, readerMisses(bankId, kinds.values(), learnedBanks));

			const counts = startingCounts(placed.flatMap(({rows}) => rows.repeated));
			const persistedTransactionIds: string[] = [];
			const placedByAccount = new Map<string, PlacedStatement[]>();
			for (const statement of placed) {
				const {id} = statement.account;
				placedByAccount.set(id, [...(placedByAccount.get(id) ?? []), statement]);
			}
			for (const reaching of placedByAccount.values()) {
				const {account, connection} = reaching[0];
				const pendingIds = new Set<string>();
				const pendingInFile: NonNullable<BankImportAccountLastDay['pending']> = [];
				const added = await this.accountHistoryWriter.addFileRows(
					write,
					{account, connection, importId: record.id},
					async ({finalDays, insert}) => {
						await matchOnAccount(
							reaching,
							finalDays,
							async (rows, numbering) => {
								const stored = await findMatchCandidates(manager, ownerId, account.id, rows, numbering);
								for (const {id, isPending} of stored) if (isPending) pendingIds.add(id);
								return stored;
							},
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
								pendingInFile.push(
									...rows.flatMap((row, rowIndex) => {
										const outcome = outcomes[rowIndex];
										return outcome.kind === 'matched' && pendingIds.has(outcome.existingId)
											? [
													{
														transactionId: outcome.existingId,
														bookedOn: matchDay(row)!,
														balanceAfter: row.balanceAfter,
													},
												]
											: [];
									}),
								);
							},
						);
						if (pendingInFile.length === 0) return;
						record.accountLastDays = record.accountLastDays.map((day) =>
							day.bankAccountId === account.id ? {...day, pending: pendingInFile} : day,
						);
						await imports.update(
							{id: record.id, accountId: ownerId},
							{accountLastDays: record.accountLastDays},
						);
					},
				);
				persistedTransactionIds.push(...added.change.writtenIds);
				if (added.balance) for (const statement of reaching) Object.assign(statement.account, added.balance);
			}
			const {rowsDoubtful: _rowsDoubtful, rowsNotInBank, ...storedCounts} = counts;
			const totals = {...storedCounts, rowsAlreadyPresent: alreadyPresent(counts)};
			Object.assign(record, totals);
			await imports.update({id: record.id, accountId: ownerId}, totals);
			if (rowsNotInBank > 0) {
				this.logger.log(
					`Import ${record.id} left out ${rowsNotInBank} row(s) on days bank sync is final for and never sent`,
				);
			}
			return {record, placed, persistedTransactionIds};
		});

		await this.derivedDataRefresh.refresh(ownerId, {
			kind: 'file-write',
			writtenIds: result.persistedTransactionIds,
		});
		const [summary] = await summarizeImports(
			this.dataSource.manager,
			ownerId,
			[result.record],
			result.placed.map(({account, connection}) => ({...account, bankConnection: connection})),
		);
		return summary;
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
			const synced = !!account && !isFileAccount(account);
			const previewed: BankImportPreviewAccount = {
				id: account?.id ?? null,
				name: account ? account.name : newAccount.name,
				alias: account?.alias ?? null,
				details: account?.details ?? null,
				cashAccountType: account?.cashAccountType ?? null,
				maskedIdentifier: maskedIban(account?.iban ?? null),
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
		const rows: BankImportPreviewRow[] = [];
		for (const [index, {account, found: stored, statements: reaching}] of [...byAccount.values()].entries()) {
			account.rowCount = (await previewMatches(reaching, null, () => [])).counts.rowsAdded;
			const finalDays = stored
				? await this.accountHistoryWriter.findFinalSyncDays(this.dataSource.manager, ownerId, stored)
				: null;
			const {counts, matched} = await previewMatches(reaching, finalDays, (incoming, numbering) =>
				stored ? findMatchCandidates(this.dataSource.manager, ownerId, stored.id, incoming, numbering) : [],
			);
			Object.assign(account, counts);
			for (const {row, outcome} of matched) rows.push(toPreviewRow(row, index, outcome));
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
			rows: rows.sort((left, right) => (right.date ?? '').localeCompare(left.date ?? '')),
		};
	}

	async findAll(ownerId: Account['id']): Promise<BankImportSummary[]> {
		const records = await this.dataSource.getRepository(BankImport).find({
			where: {accountId: ownerId},
			order: {createdAt: 'DESC', id: 'DESC'},
		});
		return summarizeImports(this.dataSource.manager, ownerId, records);
	}

	async findDoubtfulRows(
		ownerId: Account['id'],
		importId: BankImport['id'],
	): Promise<BankImportDoubtfulRowResponse[]> {
		const record = await findOwnedImport(this.dataSource.manager, ownerId, importId);
		const rows = await this.dataSource.getRepository(BankImportDoubtfulRow).find({
			where: {importId: record.id, kind: 'doubtful', resolution: IsNull()},
			order: {id: 'ASC'},
		});
		const candidateIdsByRow = await findCandidateIds(this.dataSource.manager, ownerId, rows);
		const candidateIds = [...new Set([...candidateIdsByRow.values()].flat())];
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
				candidates: candidateIdsByRow.get(doubtful.id)!.flatMap((id) => {
					const candidate = candidatesById.get(id);
					if (!candidate || candidate.bankAccountId !== doubtful.bankAccountId) return [];
					return [toDoubtfulCandidate(candidate)];
				}),
			}))
			.sort(byRowDay);
	}

	async findDecidedRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportDecidedRow[]> {
		const record = await findOwnedImport(this.dataSource.manager, ownerId, importId);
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

	async findNeverSentRows(ownerId: Account['id'], importId: BankImport['id']): Promise<BankImportNeverSentRow[]> {
		const record = await findOwnedImport(this.dataSource.manager, ownerId, importId);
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
}

const isImportIdTaken = (error: unknown) =>
	isUniqueViolation(error) &&
	((error as QueryFailedError).driverError as {constraint?: string}).constraint === 'pk_bank_imports';

function hashDrop(files: readonly Buffer[]): string {
	const hashes = files.map((file) => createHash('sha256').update(file).digest('hex'));
	if (hashes.length === 1) return hashes[0];
	return createHash('sha256').update(hashes.sort().join('\n')).digest('hex');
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

const PREVIEW_OUTCOMES = {
	new: 'add',
	matched: 'already_present',
	doubtful: 'doubtful',
	notInBank: 'not_in_bank',
} as const satisfies Record<ImportOutcome['kind'], BankImportPreviewOutcome>;

type PreviewedRow = {row: NormalizedRow; outcome: BankImportPreviewOutcome};

async function previewMatches(
	statements: ReadonlyArray<Pick<PlacedStatement, 'rows' | 'matching'>>,
	finalDays: FinalSyncDays | null,
	findStored: (
		rows: readonly NormalizedRow[],
		numbering: string | null,
	) => Promise<MatchExistingRow[]> | MatchExistingRow[],
): Promise<{counts: BankImportPreviewCounts; matched: PreviewedRow[]}> {
	const repeated = statements.flatMap(({rows}) => rows.repeated);
	const matched: PreviewedRow[] = [];
	const added: Array<StoredMatchRow & Pick<BankTransaction, 'transactionDate'>> = [];
	const counts = startingCounts(repeated);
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
		({rows, newestFirst, numbering}, outcomes, newRows) => {
			addLadderCounts(counts, outcomes);
			const outcomeOf = new Map(rows.map((row, index) => [row, PREVIEW_OUTCOMES[outcomes[index].kind]]));
			matched.push(...newestFirst.map((row) => ({row, outcome: outcomeOf.get(row)!})));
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
	matched.push(...repeated.map(({row}) => ({row, outcome: PREVIEW_OUTCOMES.matched})));
	return {
		counts: {
			rowsAdded: counts.rowsAdded,
			rowsAlreadyPresent: alreadyPresent(counts),
			rowsDoubtful: counts.rowsDoubtful,
			rowsNotInBank: counts.rowsNotInBank,
		},
		matched,
	};
}

function toPreviewRow(row: NormalizedRow, account: number, outcome: BankImportPreviewOutcome): BankImportPreviewRow {
	const {transactionDate, bookingDate, valueDate, ...input} = toTransactionInput(row, row.currency);
	return {
		date: transactionDate ?? bookingDate ?? valueDate ?? null,
		name: getBankTransactionDisplayDescription(input),
		amount: row.amount,
		currency: row.currency,
		account,
		outcome,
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

function startingCounts(repeated: readonly RepeatedRow[]): LadderCounts {
	const byReference = repeated.filter(({step}) => step === 'reference').length;
	const byBalance = repeated.filter(({step}) => step === 'balance').length;
	return {
		rowsAdded: 0,
		rowsMatchedByReference: byReference,
		rowsMatchedByBalance: byBalance,
		rowsMatchedByDate: repeated.length - byReference - byBalance,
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
