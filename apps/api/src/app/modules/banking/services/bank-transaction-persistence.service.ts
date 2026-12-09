import {Injectable, Logger} from '@nestjs/common';
import type {BankTransactionCategory} from '@wisp/contracts';
import {EntityManager, FindOptionsSelect, In, IsNull, Not, QueryRunner, Raw, Repository} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import type {CreditDebitIndicator} from '../bank-transaction-direction';
import {detectCurrencyExchangeMarker} from '../bank-transaction-financial-event';
import {
	allocateNextBankTransactionStableIdentityKey,
	assignBankTransactionStableIdentityKeys,
	bankTransactionStableIdentityKeyRange,
	createBankTransactionStableIdentityGroupKey,
	createBankTransactionStableIdentityKey,
} from '../bank-transaction-identity';
import {BankTransactionLocation, normalizeBankTransactionLocation} from '../bank-transaction-location';
import {
	MATCH_WINDOW_DAYS,
	MatchIncomingRow,
	MatchOutcome,
	matchDay,
	matchWithReferenceFallback,
} from '../bank-transaction-matcher';
import {deriveBankTransactionTextColumns} from '../bank-transaction-text-columns';
import {normalizeBankTransactionType} from '../bank-transaction-type';
import {BankTransaction} from '../bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray, normalizeBankCode, toDateOnly, truncate} from '../banking.utils';
import {
	createBankTransactionCategorizationInputHash,
	toBankTransactionCategorizationInput,
} from '../categorization/bank-transaction-categorization-input';
import {isManualCategorySource} from '../categorization/bank-transaction-categorization.types';
import {manualCategoryValues, modelCategorizableSql, syncRecheckValues} from '../categorization/category-fields';
import type {ConversionInputs} from '../converted-amounts';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {replaceHiddenSeriesPayments} from '../recurring/recurring-series-hides';
import type {FinalSyncDays, SyncCoverage} from '../sync-coverage';
import {type CarryRow, pickCarryTargets} from '../sync-sweep';
import {ImportedRowRecordsRegistry} from './imported-row-records';

const BANK_TRANSACTION_IDENTITY_SELECT = {
	id: true,
	bankAccountId: true,
	entryReference: true,
	transactionDate: true,
	bookingDate: true,
	valueDate: true,
	bookingDateFilled: true,
	valueDateFilled: true,
	amount: true,
	currency: true,
	creditDebitIndicator: true,
	bankTransactionCode: true,
	bankTransactionSubCode: true,
	bankTransactionDescription: true,
	description: true,
	counterpartyName: true,
	merchantLocation: true,
	merchantCategoryCode: true,
	remittanceInformation: true,
	instructedAmount: true,
	instructedCurrency: true,
	exchangeRate: true,
	exchangeRateUnitCurrency: true,
	exchangeRateType: true,
	referenceNumber: true,
	referenceNumberScheme: true,
	stableIdentityKey: true,
	stableIdentityGroupKey: true,
	transactionStatus: true,
} satisfies FindOptionsSelect<BankTransaction>;

export type ImportedTransactionsTarget = {
	importId: string;
	statementNumbering: string | null;
};

/**
 * An owner's choices on a row that move with it: a manual category, an own-transfer choice, leaving it out of totals, a
 * note and tags (the last three absent on choices recorded before they existed).
 */
export type OwnerEdits = {
	category: string | null;
	ownTransferOverride: OwnTransferOverride | null;
	leftOutOfTotals?: boolean;
	note?: string | null;
	tagIds?: string[];
};

type AppliedOwnerEdits = Record<'category' | 'ownTransferOverride' | 'leftOutOfTotals' | 'note' | 'tags', boolean>;

function candidateIdsOf(outcome: MatchOutcome): string[] {
	if (outcome.kind === 'matched') return [outcome.existingId];
	if (outcome.kind === 'doubtful') return outcome.candidateIds;
	return [];
}

/** Whether a row carries any choice of its owner's that moves with it. */
function hasOwnerEdits(edits: OwnerEdits): boolean {
	return Boolean(
		edits.category || edits.ownTransferOverride || edits.leftOutOfTotals || edits.note || edits.tagIds?.length,
	);
}

/** The owner's tags on each of these rows. */
export async function findTagIds(
	manager: EntityManager,
	transactionIds: readonly string[],
): Promise<Map<string, string[]>> {
	const tagIds = new Map<string, string[]>();
	if (transactionIds.length === 0) return tagIds;
	const rows: Array<{transactionId: string; tagId: string}> = await manager.query(
		`SELECT "transactionId", "tagId" FROM "bank_transaction_tags" WHERE "transactionId" = ANY($1::uuid[])
		ORDER BY "tagId"`,
		[transactionIds],
	);
	for (const {transactionId, tagId} of rows) tagIds.set(transactionId, [...(tagIds.get(transactionId) ?? []), tagId]);
	return tagIds;
}

export type SweepImportedRowsResult = {
	removedCount: number;
	recomputeIds: string[];
};

const PENDING_ROW_SQL = `UPPER(BTRIM("transactionStatus")) = 'PDNG'`;
/** A pending row's earliest date: a fetch window starting on or before it covers the row whichever date the bank filters on. */
const PENDING_ROW_START_SQL = 'LEAST("transactionDate", "bookingDate", "valueDate")';

const OWNED_BANK_ACCOUNT_SQL = `"bankAccountId" IN (
	SELECT bank_account."id" FROM "bank_accounts" bank_account
	INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
	WHERE connection."accountId" = :ownerId
)`;

export type PersistTransactionsResult = {
	transactionsAdded: number;
	insertedTransactionIds: string[];
	persistedTransactionIds: string[];
	/** Imported rows this write took over, including any the upsert skipped. */
	takenOverImportedIds: string[];
	/** The stored rows the write matched, as they were before it. */
	previousRows: readonly ConversionInputs[];
};

export type BankTransactionInput = {
	providerTransactionId?: string;
	entryReference?: string;
	merchantCategoryCode?: string;
	amount: string;
	currency: string;
	creditDebitIndicator: CreditDebitIndicator;
	status?: string;
	transactionDate?: string;
	bookingDate?: string;
	valueDate?: string;
	/**
	 * The source sent no booking date; `bookingDate` is the transaction date (bank sync), or the value date, else the
	 * transaction date (statement files).
	 */
	bookingDateFilled?: boolean;
	/** The source sent no value date; `valueDate` is the transaction date. Statement files never set it. */
	valueDateFilled?: boolean;
	description?: string;
	counterpartyName?: string;
	counterpartyIban?: string;
	counterpartyLocation?: BankTransactionLocation;
	remittanceInformation?: string;
	bankTransactionCode?: string;
	bankTransactionSubCode?: string;
	bankTransactionDescription?: string;
	balanceAfterAmount?: string;
	balanceAfterCurrency?: string;
	instructedAmount?: string;
	instructedCurrency?: string;
	exchangeRate?: string;
	exchangeRateUnitCurrency?: string;
	exchangeRateType?: string;
	referenceNumber?: string;
	referenceNumberScheme?: string;
};

type BankTransactionValues = ReturnType<BankTransactionPersistenceService['toBankTransactionValues']>;

/**
 * Banks and statement files give a row no time of day, and every row one database transaction inserts shares its
 * `now()`. Each row is stamped a microsecond before the row listed above it, counting on across the writes of one
 * transaction, so the transaction list's `createdAt` tie-break shows a day's rows in the order the bank or file
 * lists them, newest first. Updates never set it, so a row keeps the time a write first stored it. Every caller writes
 * inside a transaction; without one, each chunk of a large import would start from its own `now()`.
 */
const stampedRowsByTransaction = new WeakMap<QueryRunner, number>();

function listedOrderCreatedAt(repository: Repository<BankTransaction>, count: number) {
	const runner = repository.manager.queryRunner;
	const first = runner ? (stampedRowsByTransaction.get(runner) ?? 0) : 0;
	if (runner) stampedRowsByTransaction.set(runner, first + count);
	return Array.from({length: count}, (_, index) => () => `now() - interval '${first + index} microseconds'`);
}

@Injectable()
export class BankTransactionPersistenceService {
	private readonly logger = new Logger(BankTransactionPersistenceService.name);

	constructor(private readonly importedRowRecords: ImportedRowRecordsRegistry) {}

	/**
	 * The stored keys among the occurrences new rows of these groups could take. Each group is checked from its first
	 * occurrence until it has as many free occurrences as it has new rows, so allocating from the result never
	 * overwrites a stored row, including one that kept its key after moving to another group. The first query covers
	 * `newRows + storedRows` occurrences, which is enough unless rows moved between groups.
	 */
	private async findOccupiedTransactionIdentityKeys(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		groups: ReadonlyArray<{groupKey: string; newRows: number; storedRows: number}>,
	): Promise<Set<string>> {
		const occupied = new Set<string>();
		let ranges = groups.map(({groupKey, newRows, storedRows}) => ({
			groupKey,
			needed: newRows,
			first: 1,
			count: newRows + storedRows,
		}));
		while (ranges.length > 0) {
			const candidates = ranges.map((range) => ({
				...range,
				keys: bankTransactionStableIdentityKeyRange(range.groupKey, range.first, range.count),
			}));
			for (const keys of chunkArray(
				candidates.flatMap(({keys}) => keys),
				BATCH_WRITE_CHUNK_SIZE,
			)) {
				const rows: Array<{stableIdentityKey: string}> = await repository.query(
					`SELECT t."stableIdentityKey" FROM "bank_transactions" t
					INNER JOIN "bank_accounts" bank_account ON bank_account."id" = t."bankAccountId"
					INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
					WHERE t."bankAccountId" = $1 AND connection."accountId" = $3
						AND t."stableIdentityKey" = ANY($2::varchar[])`,
					[bankAccountId, keys, ownerId],
				);
				for (const {stableIdentityKey} of rows) occupied.add(stableIdentityKey);
			}
			ranges = candidates.flatMap(({groupKey, needed, first, count, keys}) => {
				const stillNeeded = needed - keys.filter((key) => !occupied.has(key)).length;
				return stillNeeded > 0 ? [{groupKey, needed: stillNeeded, first: first + count, count: count * 2}] : [];
			});
		}
		return occupied;
	}

	/**
	 * `syncCoverage` is the account's coverage once this fetch is recorded: sync never asks about an imported row on a
	 * day inside it, since the day becomes final and the row is then taken over or removed.
	 */
	async persistTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		transactions: readonly BankTransactionInput[],
		aspspName: string,
		syncCoverage: SyncCoverage | null = null,
	): Promise<PersistTransactionsResult> {
		const unassignedTransactionValues = transactions.map((transaction) =>
			this.toBankTransactionValues(bankAccount, transaction, aspspName),
		);
		const stableIdentityGroupKeys = [
			...new Set(unassignedTransactionValues.map(({stableIdentityGroupKey}) => stableIdentityGroupKey)),
		];
		const entryReferences = [
			...new Set(
				unassignedTransactionValues.flatMap(({entryReference}) =>
					entryReference?.trim() ? [entryReference] : [],
				),
			),
		];
		const existingTransactions = await repository.find({
			select: {
				...BANK_TRANSACTION_IDENTITY_SELECT,
				categoryInputHash: true,
				categorySource: true,
				categoryStatus: true,
				importId: true,
				financialEventType: true,
			},
			// Include every same-reference candidate, not just pending rows: repeated references
			// and already-booked copies must make a cross-group transition ambiguous.
			where: entryReferences.length
				? [
						{bankAccountId: bankAccount.id, stableIdentityGroupKey: In(stableIdentityGroupKeys)},
						{bankAccountId: bankAccount.id, entryReference: In(entryReferences)},
					]
				: {bankAccountId: bankAccount.id, stableIdentityGroupKey: In(stableIdentityGroupKeys)},
		});
		// Rows the assignment cannot match need free occurrences of their group; a stored row can hold one of them
		// after it moved to another group, so look at the keys themselves, not just the rows of the group.
		const countByGroup = (rows: ReadonlyArray<{stableIdentityGroupKey: string}>) =>
			rows.reduce(
				(counts, {stableIdentityGroupKey}) =>
					counts.set(stableIdentityGroupKey, (counts.get(stableIdentityGroupKey) ?? 0) + 1),
				new Map<string, number>(),
			);
		const newRowsByGroup = countByGroup(unassignedTransactionValues);
		const storedRowsByGroup = countByGroup(existingTransactions);
		const occupiedIdentityKeys = await this.findOccupiedTransactionIdentityKeys(
			repository,
			ownerId,
			bankAccount.id,
			stableIdentityGroupKeys.map((groupKey) => ({
				groupKey,
				newRows: newRowsByGroup.get(groupKey) ?? 0,
				storedRows: storedRowsByGroup.get(groupKey) ?? 0,
			})),
		);
		let transactionValues = assignBankTransactionStableIdentityKeys(
			unassignedTransactionValues,
			existingTransactions,
			occupiedIdentityKeys,
		);
		// A pending row never takes over an imported row, even one equal to it in every identity field: it gets a
		// key of its own, and the imported row stays reserved (and is asked about when the row books).
		const importedByKey = new Map(
			existingTransactions.flatMap((row) => (row.importId ? [[row.stableIdentityKey, row] as const] : [])),
		);
		const kept = new Set<BankTransaction>();
		for (;;) {
			const blocked = transactionValues.flatMap((value) => {
				const row = isPendingStatus(value.transactionStatus) && importedByKey.get(value.stableIdentityKey);
				return row ? [row] : [];
			});
			if (blocked.length === 0) break;
			blocked.forEach((row) => kept.add(row));
			transactionValues = assignBankTransactionStableIdentityKeys(
				unassignedTransactionValues,
				existingTransactions.filter((row) => !kept.has(row)),
				new Set([...occupiedIdentityKeys, ...[...kept].map(({stableIdentityKey}) => stableIdentityKey)]),
			);
		}
		const stableIdentityKeys = transactionValues.map(({stableIdentityKey}) => stableIdentityKey);
		// Rows the write takes over from a file import: imported rows it updates by identity, and imported twins the
		// ladder finds for rows it would otherwise insert. Accounts without imported rows skip this entirely.
		const importedRows: Array<{importId: string}> = await repository.query(
			`SELECT DISTINCT "importId" FROM "bank_transactions" WHERE "bankAccountId" = $1 AND "importId" IS NOT NULL`,
			[bankAccount.id],
		);
		const hasImportedRows = importedRows.length > 0;
		// Their import records before any of their rows, as the sweep takes them: an import can be filed under another
		// bank, whose removal deletes the record and then clears the rows' import.
		await this.importedRowRecords.records.lockImports(
			repository.manager,
			ownerId,
			importedRows.map(({importId}) => importId),
		);
		const {takenOverIds, questions} = hasImportedRows
			? await this.adoptImportedTwins(
					repository,
					bankAccount,
					transactionValues,
					existingTransactions,
					syncCoverage,
				)
			: {takenOverIds: [], questions: new Map<string, ImportQuestion>()};
		// The exchange recompute after the sync decides which marked rows are exchanges.
		const exchangeMarkerKeys = transactionValues.flatMap((value) =>
			detectCurrencyExchangeMarker({
				accountCurrency: bankAccount.currency,
				transactionCurrency: value.currency,
				creditDebitIndicator: value.creditDebitIndicator,
				description: value.description,
				bankTransactionCode: value.bankTransactionCode,
				bankTransactionSubCode: value.bankTransactionSubCode,
				bankTransactionDescription: value.bankTransactionDescription,
			})
				? [value.stableIdentityKey]
				: [],
		);

		const conflictColumns = ['bankAccountId', 'stableIdentityKey'];
		const overwriteColumns = Object.keys(transactionValues[0]).filter(
			(column) => !conflictColumns.includes(column),
		);
		const createdAt = listedOrderCreatedAt(repository, transactionValues.length);
		const upsertResult = await repository
			.createQueryBuilder()
			.insert()
			.into(BankTransaction)
			.values(transactionValues.map((value, position) => ({...value, createdAt: createdAt[position]})))
			.orUpdate(overwriteColumns, conflictColumns, {
				// A row the categorization worker holds keeps its values until the worker finishes, except one that
				// now carries a currency exchange marker, so the exchange recompute can take it out of categorization.
				overwriteCondition: {
					where: exchangeMarkerKeys.length
						? '("bank_transactions"."categoryStatus" IS DISTINCT FROM :processingStatus OR EXCLUDED."stableIdentityKey" IN (:...exchangeMarkerKeys))'
						: '"bank_transactions"."categoryStatus" IS DISTINCT FROM :processingStatus',
					parameters: {processingStatus: 'PROCESSING', exchangeMarkerKeys},
				},
			})
			// xmax is 0 only on a freshly inserted row version, so it tells inserts apart from updates.
			.returning('"id", ("xmax" = 0) AS "inserted"')
			// Rows skipped by the condition are missing from RETURNING, so merging it back by position would hand
			// the wrong ids to the values; keep them unmodified.
			.updateEntity(false)
			.execute();
		const insertedTransactionIds = this.getInsertedTransactionIds(upsertResult.raw);
		const transactionsAdded = insertedTransactionIds.length;
		// A row the upsert skipped (held by the categorization worker) keeps its import until a later sync writes it.
		const writtenIds = new Set((upsertResult.raw as Array<{id: string}>).map(({id}) => id));
		const adoptedIds = takenOverIds.filter((id) => writtenIds.has(id));
		for (const ids of chunkArray(adoptedIds, BATCH_WRITE_CHUNK_SIZE)) {
			// The row now belongs to the bank's history, so removing its import leaves it.
			await repository.update({id: In(ids)}, {importId: null, statementNumbering: null});
		}
		if (hasImportedRows)
			await this.recordImportQuestions(repository, ownerId, bankAccount.id, questions, adoptedIds);

		const transactionByStableIdentityKey = new Map(
			transactionValues.map((value) => [value.stableIdentityKey, value]),
		);
		// A row whose classification-relevant fields changed goes back to the model, keeping its category until the new
		// one lands. Both sides are hashed here with the current rules, so a hash stored under older rules (which, for
		// example, still covered the dates) never counts as a change.
		const recheckIds: string[] = [];
		for (const existingTransaction of existingTransactions) {
			const currentValue = transactionByStableIdentityKey.get(existingTransaction.stableIdentityKey);
			if (
				!currentValue ||
				// A row without a stored hash has never been categorized for this input.
				(existingTransaction.categoryInputHash !== null &&
					createBankTransactionCategorizationInputHash(
						toBankTransactionCategorizationInput({...existingTransaction, aspspName}),
					) === currentValue.categoryInputHash)
			) {
				continue;
			}
			recheckIds.push(existingTransaction.id);
		}

		for (const ids of chunkArray(recheckIds, BATCH_WRITE_CHUNK_SIZE)) {
			// Eligibility is decided here, at write time, so a label the row gained or lost since the read above counts.
			// The guards are evaluated per row, so one statement matches per-row updates exactly.
			await repository
				.createQueryBuilder()
				.update(BankTransaction)
				.set(syncRecheckValues())
				.where('"bankAccountId" = :bankAccountId', {bankAccountId: bankAccount.id})
				.andWhere(OWNED_BANK_ACCOUNT_SQL, {ownerId})
				.andWhere('id IN (:...ids)', {ids})
				.andWhere(modelCategorizableSql())
				.andWhere('"categoryStatus" IN (:...recheckStatuses)', {
					recheckStatuses: ['COMPLETED', 'FAILED', 'SKIPPED', 'NOT_APPLICABLE'],
				})
				.execute();
		}

		const persistedRows = await repository.find({
			select: {id: true},
			where: {bankAccountId: bankAccount.id, stableIdentityKey: In(stableIdentityKeys)},
		});

		return {
			transactionsAdded,
			insertedTransactionIds,
			persistedTransactionIds: persistedRows.map(({id}) => id),
			takenOverImportedIds: takenOverIds,
			previousRows: existingTransactions,
		};
	}

	/**
	 * Plain inserts, never matched to a stored row: the caller has already left out the duplicates, so a key collision
	 * fails the import instead of overwriting a stored row.
	 */
	async insertImportedTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		transactions: readonly BankTransactionInput[],
		aspspName: string,
		{importId, statementNumbering}: ImportedTransactionsTarget,
	): Promise<{insertedTransactionIds: string[]}> {
		const unassignedTransactionValues = transactions.map((transaction) =>
			this.toBankTransactionValues(bankAccount, transaction, aspspName),
		);
		const newRowsByGroup = new Map<string, number>();
		for (const {stableIdentityGroupKey} of unassignedTransactionValues) {
			newRowsByGroup.set(stableIdentityGroupKey, (newRowsByGroup.get(stableIdentityGroupKey) ?? 0) + 1);
		}
		const usedKeys = await this.findOccupiedTransactionIdentityKeys(
			repository,
			ownerId,
			bankAccount.id,
			[...newRowsByGroup].map(([groupKey, newRows]) => ({groupKey, newRows, storedRows: 0})),
		);
		const transactionValues = unassignedTransactionValues.map((value) => {
			const {stableIdentityKey} = allocateNextBankTransactionStableIdentityKey(
				value.stableIdentityGroupKey,
				usedKeys,
			);
			usedKeys.add(stableIdentityKey);
			return {...value, stableIdentityKey, importId, statementNumbering};
		});
		const insertedTransactionIds: string[] = [];
		const createdAt = listedOrderCreatedAt(repository, transactionValues.length);
		const listedValues = transactionValues.map((value, position) => ({...value, createdAt: createdAt[position]}));
		for (const chunk of chunkArray(listedValues, BATCH_WRITE_CHUNK_SIZE)) {
			const result = await repository
				.createQueryBuilder()
				.insert()
				.into(BankTransaction)
				.values(chunk)
				.returning('"id"')
				.updateEntity(false)
				.execute();
			insertedTransactionIds.push(...(result.raw as Array<{id: string}>).map(({id}) => id));
		}
		return {insertedTransactionIds};
	}

	/**
	 * The adopted row joins `existingTransactions`, so the usual re-categorization and base-amount rules see it. Pending
	 * rows adopt nothing. An imported row a doubtful incoming row may be, or one that looks like a booked row continuing a
	 * stored pending row, gets a question instead.
	 */
	private async adoptImportedTwins(
		repository: Repository<BankTransaction>,
		bankAccount: BankAccount,
		transactionValues: ReadonlyArray<
			BankTransactionValues & {
				stableIdentityKey: string;
				stableIdentityGroupKey: string;
			}
		>,
		existingTransactions: BankTransaction[],
		syncCoverage: SyncCoverage | null,
	): Promise<{takenOverIds: string[]; questions: Map<string, ImportQuestion>}> {
		const existingByIdentity = new Map(
			existingTransactions.flatMap((transaction) =>
				transaction.stableIdentityKey ? [[transaction.stableIdentityKey, transaction] as const] : [],
			),
		);
		const takenOverIds = new Set<string>();
		const questions = new Map<string, ImportQuestion>();
		const toAdopt: Array<(typeof transactionValues)[number]> = [];
		const continued: Array<{value: (typeof transactionValues)[number]; stored: BankTransaction}> = [];
		for (const value of transactionValues) {
			const existing = existingByIdentity.get(value.stableIdentityKey);
			if (!existing) {
				if (!isPendingStatus(value.transactionStatus)) toAdopt.push(value);
			} else if (existing.importId) takenOverIds.add(existing.id);
			else if (isPendingStatus(existing.transactionStatus) && !isPendingStatus(value.transactionStatus)) {
				continued.push({value, stored: existing});
			}
		}
		const days = [...toAdopt, ...continued.map(({value}) => value)].flatMap((value) => {
			const day = matchDay(value);
			return day ? [day] : [];
		});
		if (days.length === 0) return {takenOverIds: [...takenOverIds], questions};
		days.sort();

		const imported = await repository.find({
			select: {
				...BANK_TRANSACTION_IDENTITY_SELECT,
				categoryInputHash: true,
				categorySource: true,
				categoryStatus: true,
				importId: true,
				balanceAfterAmount: true,
				counterpartyIban: true,
				createdAt: true,
			},
			where: {
				bankAccountId: bankAccount.id,
				importId: Not(IsNull()),
				bookingDate: Raw(
					(column) =>
						`COALESCE(${column}, "valueDate") BETWEEN (:from)::date - ${MATCH_WINDOW_DAYS} AND (:to)::date + ${MATCH_WINDOW_DAYS}`,
					{from: days[0], to: days.at(-1)},
				),
			},
		});
		const candidates = imported.filter(({id}) => !takenOverIds.has(id));
		const toExisting = (transaction: BankTransaction) => ({
			...toMatchRow(transaction),
			id: transaction.id,
			createdAt: transaction.createdAt,
			source: transaction.importId,
		});
		const ask = (transaction: BankTransaction, candidate: {key?: string; id?: string}) => {
			// Inside coverage the row waits for its day to become final instead.
			const day = matchDay(transaction);
			if (syncCoverage && day && day >= syncCoverage.from && day <= syncCoverage.through) return;
			const question = questions.get(transaction.id) ?? {
				imported: transaction,
				candidateKeys: [],
				candidateIds: [],
			};
			if (candidate.key) question.candidateKeys.push(candidate.key);
			if (candidate.id) question.candidateIds.push(candidate.id);
			questions.set(transaction.id, question);
		};
		const candidatesById = new Map(candidates.map((transaction) => [transaction.id, transaction]));
		const {outcomes} = matchWithReferenceFallback(toAdopt.map(toMatchRow), candidates.map(toExisting), {
			uniqueCandidatesOnly: true,
			pairLookAlikeGroups: true,
		});
		for (const [index, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'matched') continue;
			const value = toAdopt[index];
			const twin = candidatesById.get(outcome.existingId)!;
			await repository.update(
				{id: twin.id},
				{stableIdentityKey: value.stableIdentityKey, stableIdentityGroupKey: value.stableIdentityGroupKey},
			);
			existingTransactions.push({
				...twin,
				stableIdentityKey: value.stableIdentityKey,
				stableIdentityGroupKey: value.stableIdentityGroupKey,
			});
			takenOverIds.add(twin.id);
		}
		for (const [index, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'doubtful') continue;
			for (const id of outcome.candidateIds) {
				if (!takenOverIds.has(id)) ask(candidatesById.get(id)!, {key: toAdopt[index].stableIdentityKey});
			}
		}
		// A booked row continuing a pending one is already stored, so an imported look-alike is only ever asked about.
		const left = candidates.filter(({id}) => !takenOverIds.has(id));
		if (continued.length > 0 && left.length > 0) {
			const {outcomes: continuedOutcomes} = matchWithReferenceFallback(
				continued.map(({value}) => toMatchRow(value)),
				left.map(toExisting),
				{uniqueCandidatesOnly: true},
			);
			for (const [index, outcome] of continuedOutcomes.entries()) {
				for (const id of candidateIdsOf(outcome))
					ask(candidatesById.get(id)!, {id: continued[index].stored.id});
			}
		}
		return {takenOverIds: [...takenOverIds], questions};
	}

	private async recordImportQuestions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountId: string,
		questions: ReadonlyMap<string, ImportQuestion>,
		adoptedIds: readonly string[],
	): Promise<void> {
		const records = this.importedRowRecords.records;
		await records.recordTakenOver(repository.manager, ownerId, bankAccountId, adoptedIds);
		const keys = [...new Set([...questions.values()].flatMap(({candidateKeys}) => candidateKeys))];
		const idByKey = new Map(
			keys.length === 0
				? []
				: (
						await repository.find({
							select: {id: true, stableIdentityKey: true},
							where: {bankAccountId, stableIdentityKey: In(keys)},
						})
					).map(({id, stableIdentityKey}) => [stableIdentityKey, id] as const),
		);
		const asking = [...questions.values()].flatMap(({imported, candidateKeys, candidateIds}) => {
			const ids = [
				...new Set([...candidateIds, ...candidateKeys.flatMap((key) => idByKey.get(key) ?? [])]),
			].filter((id) => id !== imported.id);
			return ids.length === 0 ? [] : [{imported, candidateIds: ids}];
		});
		const asked = await records.askAbout(repository.manager, ownerId, bankAccountId, asking);
		if (asked > 0) this.logger.log(`Sync asked about ${asked} imported transaction(s) it could not match alone.`);
	}

	/**
	 * Bank sync is final for `finalDays`: it sent every payment of those days, and will never read them again. An
	 * imported row there that sync did not take over is one the bank never sent, so it is removed, with a snapshot on
	 * its import (`removed_by_sync`) the owner can add back. Its manual category and own-transfer choice move to the
	 * closest synced look-alike (`pickCarryTargets`) where that row has none, and its recurring hides follow it there.
	 * Rows the owner kept stay: any row a resolution `new` points at (`resolvedTransactionId`), whether added from a
	 * never-sent list, inserted by answering a doubtful row, or kept by answering a sync's question that it is a payment
	 * of its own. So do the rows this write took over (`takenOverIds`), even one the upsert skipped. Open questions about removed rows go with them; answered ones keep their answer.
	 */
	async sweepImportedRows(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		finalDays: FinalSyncDays,
		aspspName: string,
		takenOverIds: readonly string[],
	): Promise<SweepImportedRowsResult> {
		const records = this.importedRowRecords.records;
		const onFinalDays: Array<{id: string; importId: string}> = await repository.query(
			`SELECT t."id", t."importId" FROM "bank_transactions" t
			INNER JOIN "bank_accounts" bank_account ON bank_account."id" = t."bankAccountId"
			INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE t."bankAccountId" = $1 AND connection."accountId" = $5
				AND t."importId" IS NOT NULL AND NOT (${PENDING_ROW_SQL})
				AND COALESCE(t."bookingDate", t."valueDate") BETWEEN $2::date AND $3::date
				AND NOT (t."id" = ANY($4::uuid[]))`,
			[bankAccount.id, finalDays.from, finalDays.through, takenOverIds, ownerId],
		);
		if (onFinalDays.length === 0) return {removedCount: 0, recomputeIds: []};
		// Their import records first, so a removal of the bank they are filed under, which deletes the records and then
		// clears the rows' import, waits for the sweep or makes it wait. A row whose record went meanwhile stays. An
		// owner's answer holds its import record too, so the rows kept are read once these are locked.
		const importIds = await records.lockImports(repository.manager, ownerId, [
			...new Set(onFinalDays.map(({importId}) => importId)),
		]);
		const kept = await records.findKeptByOwner(
			repository.manager,
			ownerId,
			onFinalDays.map(({id}) => id),
		);
		const removedIds = onFinalDays.filter(({id, importId}) => importIds.has(importId) && !kept.has(id));
		if (removedIds.length === 0) return {removedCount: 0, recomputeIds: []};
		// Locked, so an edit saved meanwhile either lands before the snapshot or finds the row gone.
		const removed = await repository.find({
			// The owner's accounts by subquery: a relation filter's outer join cannot be locked.
			where: {
				id: In(removedIds.map(({id}) => id)),
				importId: In([...importIds]),
				bankAccountId: Raw((column) => `${column} = :bankAccountId AND ${OWNED_BANK_ACCOUNT_SQL}`, {
					bankAccountId: bankAccount.id,
					ownerId,
				}),
			},
			order: {bookingDate: 'ASC', id: 'ASC'},
			lock: {mode: 'pessimistic_write'},
		});
		const ids = removed.map(({id}) => id);
		const days = removed.flatMap((row) => matchDay(row) ?? []).sort();
		const pool: BankTransaction[] = days.length
			? await repository.find({
					select: {
						id: true,
						amount: true,
						currency: true,
						bookingDate: true,
						valueDate: true,
						counterpartyName: true,
						description: true,
					},
					where: {
						bankAccountId: bankAccount.id,
						importId: IsNull(),
						...(takenOverIds.length ? {id: Not(In([...takenOverIds]))} : {}),
						transactionStatus: Raw((column) => `UPPER(BTRIM(COALESCE(${column}, ''))) <> 'PDNG'`),
						bookingDate: Raw(
							(column) =>
								`COALESCE(${column}, "valueDate") BETWEEN (:from)::date - ${MATCH_WINDOW_DAYS} AND (:to)::date + ${MATCH_WINDOW_DAYS}`,
							{from: days[0], to: days.at(-1)},
						),
					},
				})
			: [];
		const toCarryRow = (row: BankTransaction): CarryRow => ({
			id: row.id,
			amount: row.amount,
			currency: row.currency,
			bookingDate: row.bookingDate,
			valueDate: row.valueDate,
			text: toMatchRow(row).text ?? null,
		});
		const tagIds = await findTagIds(repository.manager, ids);
		const editsOf = (row: BankTransaction): OwnerEdits | null => {
			const edits: OwnerEdits = {
				category: isManualCategorySource(row.categorySource) ? row.category : null,
				ownTransferOverride: row.ownTransferOverride,
				leftOutOfTotals: row.leftOutOfTotals,
				note: row.note,
				tagIds: tagIds.get(row.id) ?? [],
			};
			return hasOwnerEdits(edits) ? edits : null;
		};
		// Rows with edits choose first, so a row without any never takes the look-alike one with edits needs. The
		// others still get one of the rest, which their recurring hides follow.
		const withEdits = removed.filter((row) => editsOf(row));
		const targets = pickCarryTargets(withEdits.map(toCarryRow), pool.map(toCarryRow));
		const chosen = new Set([...targets.values()].filter((id): id is string => id !== null));
		for (const [id, target] of pickCarryTargets(
			removed.filter((row) => !editsOf(row)).map(toCarryRow),
			pool.filter(({id}) => !chosen.has(id)).map(toCarryRow),
		))
			targets.set(id, target);
		const recomputeIds: string[] = [];
		let moved = 0;
		for (const row of withEdits) {
			const target = targets.get(row.id);
			if (!target) continue;
			const applied = await this.applyOwnerEdits(repository, ownerId, target, editsOf(row)!, aspspName);
			if (Object.values(applied).some(Boolean)) moved += 1;
			if (applied.ownTransferOverride) recomputeIds.push(target);
		}

		// A hidden series keeps following the payment: the look-alike stands in for the removed row, or it drops out.
		await replaceHiddenSeriesPayments(
			repository.manager,
			ownerId,
			bankAccount.id,
			new Map(removed.map((row) => [row.id, targets.get(row.id) ?? null])),
		);
		await records.recordRemovedBySync(
			repository.manager,
			ownerId,
			bankAccount.id,
			removed.map((row) => ({row, ownerEdits: editsOf(row)})),
		);

		const formerCounterpartIds: string[] = [];
		for (const chunk of chunkArray(ids, BATCH_WRITE_CHUNK_SIZE)) {
			const result: unknown = await repository.query(
				`DELETE FROM "bank_transactions" WHERE "id" = ANY($1::uuid[]) RETURNING "ownTransferCounterpartId"`,
				[chunk],
			);
			// TypeORM returns [rows, affected] for a DELETE on PostgreSQL.
			const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : []) as Array<{
				ownTransferCounterpartId: string | null;
			}>;
			formerCounterpartIds.push(...rows.flatMap(({ownTransferCounterpartId}) => ownTransferCounterpartId ?? []));
		}
		this.logger.log(
			`Sync removed ${removed.length} imported row(s) it never sent on days it is final for, from ${new Set(removed.map(({importId}) => importId)).size} import(s); edits moved for ${moved}.`,
		);
		return {removedCount: removed.length, recomputeIds: [...new Set([...formerCounterpartIds, ...recomputeIds])]};
	}

	/**
	 * Moves an imported-files account's rows into a synced account that holds the same real account (a join). The
	 * synced account's booked rows run the takeover's ladder against them, roles as a sync's: a pair keeps the bank's
	 * row, which receives the imported row's edits where it has none of its own (`applyOwnerEdits`), and its recurring
	 * hides, and the imported row goes. The rest move over with identity keys of the synced account. Outside
	 * `syncCoverage` an imported look-alike the ladder cannot pair is asked about, as a sync asks; inside it the caller's
	 * sweep settles it. The caller locks both accounts and their import records first.
	 */
	async joinImportedRows(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		imported: BankAccount,
		synced: BankAccount,
		aspspName: string,
		syncCoverage: SyncCoverage | null,
	): Promise<{replacedCount: number; movedCount: number}> {
		const rows = await repository.find({
			// The owner's accounts by subquery: a relation filter's outer join cannot be locked.
			where: {
				bankAccountId: Raw((column) => `${column} = :bankAccountId AND ${OWNED_BANK_ACCOUNT_SQL}`, {
					bankAccountId: imported.id,
					ownerId,
				}),
			},
			order: {bookingDate: 'ASC', id: 'ASC'},
			lock: {mode: 'pessimistic_write'},
		});
		if (rows.length === 0) return {replacedCount: 0, movedCount: 0};
		const days = rows.flatMap((row) => matchDay(row) ?? []).sort();
		const bankRows = days.length
			? await repository.find({
					select: {...BANK_TRANSACTION_IDENTITY_SELECT, balanceAfterAmount: true, createdAt: true},
					where: {
						bankAccountId: Raw((column) => `${column} = :bankAccountId AND ${OWNED_BANK_ACCOUNT_SQL}`, {
							bankAccountId: synced.id,
							ownerId,
						}),
						importId: IsNull(),
						transactionStatus: Raw((column) => `UPPER(BTRIM(COALESCE(${column}, ''))) <> 'PDNG'`),
						bookingDate: Raw(
							(column) =>
								`COALESCE(${column}, "valueDate") BETWEEN (:from)::date - ${MATCH_WINDOW_DAYS} AND (:to)::date + ${MATCH_WINDOW_DAYS}`,
							{from: days[0], to: days.at(-1)},
						),
					},
				})
			: [];
		const {outcomes} = matchWithReferenceFallback(
			bankRows.map(toMatchRow),
			rows.map((row) => ({...toMatchRow(row), id: row.id, createdAt: row.createdAt, source: row.importId})),
			{uniqueCandidatesOnly: true, pairLookAlikeGroups: true},
		);

		const tagIds = await findTagIds(
			repository.manager,
			rows.map(({id}) => id),
		);
		const replaced = new Map<string, string>();
		for (const [index, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'matched') continue;
			const row = rows.find(({id}) => id === outcome.existingId)!;
			const edits: OwnerEdits = {
				category: isManualCategorySource(row.categorySource) ? row.category : null,
				ownTransferOverride: row.ownTransferOverride,
				leftOutOfTotals: row.leftOutOfTotals,
				note: row.note,
				tagIds: tagIds.get(row.id) ?? [],
			};
			if (hasOwnerEdits(edits))
				await this.applyOwnerEdits(repository, ownerId, bankRows[index].id, edits, aspspName);
			replaced.set(row.id, bankRows[index].id);
		}
		if (replaced.size > 0) {
			await replaceHiddenSeriesPayments(repository.manager, ownerId, imported.id, replaced);
			await this.importedRowRecords.records.recordTakenOver(repository.manager, ownerId, imported.id, [
				...replaced.keys(),
			]);
			for (const chunk of chunkArray([...replaced.keys()], BATCH_WRITE_CHUNK_SIZE)) {
				await repository.query(
					`DELETE FROM "bank_transactions" row
					USING "bank_accounts" bank_account, "bank_connections" connection
					WHERE row."id" = ANY($1::uuid[]) AND bank_account."id" = row."bankAccountId"
						AND connection."id" = bank_account."bankConnectionId" AND connection."accountId" = $2`,
					[chunk, ownerId],
				);
			}
		}

		const moving = rows.filter(({id}) => !replaced.has(id));
		const grouped = moving.map((row) => ({
			row,
			groupKey: createBankTransactionStableIdentityGroupKey({...row, bankAccountId: synced.id}),
		}));
		const counts = new Map<string, number>();
		for (const {groupKey} of grouped) counts.set(groupKey, (counts.get(groupKey) ?? 0) + 1);
		const used = await this.findOccupiedTransactionIdentityKeys(
			repository,
			ownerId,
			synced.id,
			[...counts].map(([groupKey, newRows]) => ({groupKey, newRows, storedRows: 0})),
		);
		const next = new Map<string, number>();
		const moved = grouped.map(({row, groupKey}) => {
			const {stableIdentityKey, nextOccurrence} = allocateNextBankTransactionStableIdentityKey(
				groupKey,
				used,
				next.get(groupKey) ?? 1,
			);
			used.add(stableIdentityKey);
			next.set(groupKey, nextOccurrence);
			return {id: row.id, groupKey, stableIdentityKey};
		});
		for (const chunk of chunkArray(moved, BATCH_WRITE_CHUNK_SIZE)) {
			await repository.query(
				`UPDATE "bank_transactions" row
				SET "bankAccountId" = $1, "stableIdentityGroupKey" = moved."groupKey", "stableIdentityKey" = moved."key",
					"updatedAt" = CURRENT_TIMESTAMP
				FROM unnest($2::uuid[], $3::varchar[], $4::varchar[]) AS moved("id", "groupKey", "key"),
					"bank_accounts" bank_account, "bank_connections" connection
				WHERE row."id" = moved."id" AND row."bankAccountId" = $5 AND bank_account."id" = row."bankAccountId"
					AND connection."id" = bank_account."bankConnectionId" AND connection."accountId" = $6`,
				[
					synced.id,
					chunk.map(({id}) => id),
					chunk.map(({groupKey}) => groupKey),
					chunk.map(({stableIdentityKey}) => stableIdentityKey),
					imported.id,
					ownerId,
				],
			);
		}

		const asking = outcomes.flatMap((outcome, index) => {
			if (outcome.kind !== 'doubtful') return [];
			return outcome.candidateIds.flatMap((id) => {
				const row = moving.find((candidate) => candidate.id === id);
				const day = row && matchDay(row);
				// Inside coverage the row waits for its day to become final instead.
				if (!row?.importId || (syncCoverage && day && day >= syncCoverage.from && day <= syncCoverage.through))
					return [];
				return [{imported: {...row, bankAccountId: synced.id}, candidateIds: [bankRows[index].id]}];
			});
		});
		if (asking.length > 0) {
			await this.importedRowRecords.records.askAbout(repository.manager, ownerId, synced.id, asking);
		}
		return {replacedCount: replaced.size, movedCount: moved.length};
	}

	/** Each edit lands only where the row has none of its own at the moment of the write, so a choice saved meanwhile is kept. */
	async applyOwnerEdits(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		transactionId: string,
		edits: OwnerEdits,
		aspspName: string | undefined,
	): Promise<AppliedOwnerEdits> {
		const applied = {category: false, ownTransferOverride: false, leftOutOfTotals: false, note: false, tags: false};
		if (edits.category) {
			const target = await repository.findOneBy({
				id: transactionId,
				bankAccount: {bankConnection: {accountId: ownerId}},
			});
			if (target && !isManualCategorySource(target.categorySource)) {
				const inputHash = createBankTransactionCategorizationInputHash(
					toBankTransactionCategorizationInput({...target, aspspName}),
				);
				const result = await repository
					.createQueryBuilder()
					.update()
					.set(manualCategoryValues(edits.category as BankTransactionCategory, inputHash))
					.where('id = :id', {id: transactionId})
					.andWhere(OWNED_BANK_ACCOUNT_SQL, {ownerId})
					.andWhere(`"categorySource" IS DISTINCT FROM 'MANUAL'`)
					.execute();
				applied.category = (result.affected ?? 0) > 0;
			}
		}
		if (edits.ownTransferOverride) {
			const result = await repository
				.createQueryBuilder()
				.update()
				.set({ownTransferOverride: edits.ownTransferOverride})
				.where('id = :id', {id: transactionId})
				.andWhere(OWNED_BANK_ACCOUNT_SQL, {ownerId})
				.andWhere(`"ownTransferOverride" IS NULL`)
				.execute();
			applied.ownTransferOverride = (result.affected ?? 0) > 0;
		}
		if (edits.leftOutOfTotals) {
			const result = await repository
				.createQueryBuilder()
				.update()
				.set({leftOutOfTotals: true})
				.where('id = :id', {id: transactionId})
				.andWhere(OWNED_BANK_ACCOUNT_SQL, {ownerId})
				.andWhere(`NOT "leftOutOfTotals"`)
				.execute();
			applied.leftOutOfTotals = (result.affected ?? 0) > 0;
		}
		if (edits.note) {
			const result = await repository
				.createQueryBuilder()
				.update()
				.set({note: edits.note})
				.where('id = :id', {id: transactionId})
				.andWhere(OWNED_BANK_ACCOUNT_SQL, {ownerId})
				.andWhere(`"note" IS NULL`)
				.execute();
			applied.note = (result.affected ?? 0) > 0;
		}
		if (edits.tagIds?.length) {
			// Only tags the owner still has: one deleted since the choice was recorded is gone.
			const added = await repository.manager.query<unknown[]>(
				`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
				SELECT transaction."id", tag."id"
				FROM "bank_transactions" transaction
				JOIN "bank_accounts" account ON account."id" = transaction."bankAccountId"
				JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"
				JOIN "tags" tag ON tag."accountId" = connection."accountId"
				WHERE transaction."id" = $1 AND connection."accountId" = $2 AND tag."id" = ANY($3::uuid[])
				ON CONFLICT DO NOTHING
				RETURNING "tagId"`,
				[transactionId, ownerId, edits.tagIds],
			);
			applied.tags = added.length > 0;
		}
		return applied;
	}

	/** The earliest date of each account's pending rows, so the account's next fetch still covers all of them. */
	async findPendingTransactionStarts(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountIds: readonly string[],
	): Promise<Map<string, string>> {
		if (bankAccountIds.length === 0) return new Map();
		const rows: Array<{bankAccountId: string; start: string | null}> = await repository.query(
			`SELECT t."bankAccountId", to_char(MIN(${PENDING_ROW_START_SQL}), 'YYYY-MM-DD') AS "start"
			FROM "bank_transactions" t
			INNER JOIN "bank_accounts" bank_account ON bank_account."id" = t."bankAccountId"
			INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE t."bankAccountId" = ANY($1::uuid[]) AND connection."accountId" = $2 AND ${PENDING_ROW_SQL}
			GROUP BY t."bankAccountId"`,
			[bankAccountIds, ownerId],
		);
		return new Map(rows.flatMap(({bankAccountId, start}) => (start ? [[bankAccountId, start] as const] : [])));
	}

	/**
	 * Pending rows are temporary. After a complete fetch from `coveredFrom` (null: the account's whole history), a
	 * pending row of that window the fetch did not return was released or booked as another row, so it is deleted.
	 * Rows without any date count as covered. Returns the own-transfer counterparts the deleted rows were paired with,
	 * whose own-transfer state the recompute after the sync must decide again.
	 */
	async removeUnreturnedPendingTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		returnedTransactionIds: readonly string[],
		coveredFrom: string | null,
	): Promise<string[]> {
		const result: unknown = await repository.query(
			`DELETE FROM "bank_transactions" t
			USING "bank_accounts" bank_account, "bank_connections" connection
			WHERE t."bankAccountId" = $1 AND bank_account."id" = t."bankAccountId"
				AND connection."id" = bank_account."bankConnectionId" AND connection."accountId" = $4
				AND ${PENDING_ROW_SQL}
				AND NOT (t."id" = ANY($2::uuid[]))
				AND ($3::date IS NULL OR COALESCE(${PENDING_ROW_START_SQL}, $3::date) >= $3::date)
			RETURNING t."ownTransferCounterpartId"`,
			[bankAccountId, returnedTransactionIds, coveredFrom, ownerId],
		);
		// TypeORM returns [rows, affected] for a DELETE on PostgreSQL.
		const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : (result ?? [])) as Array<{
			ownTransferCounterpartId: string | null;
		}>;
		return rows.flatMap(({ownTransferCounterpartId}) =>
			ownTransferCounterpartId ? [ownTransferCounterpartId] : [],
		);
	}

	private toBankTransactionValues(bankAccount: BankAccount, transaction: BankTransactionInput, aspspName: string) {
		const creditDebitIndicator = transaction.creditDebitIndicator;
		const amount = this.toSignedAmount(transaction.amount, creditDebitIndicator);
		const currency = normalizeBankCode(transaction.currency);
		const description = truncate(transaction.description, 500);
		const counterpartyName = truncate(transaction.counterpartyName, 255);
		const counterpartyIban = transaction.counterpartyIban ?? null;
		const {displayDescription, merchantKey} = deriveBankTransactionTextColumns({
			description,
			counterpartyName,
			creditDebitIndicator,
		});
		const remittanceInformation = truncate(transaction.remittanceInformation, 10_000);
		const transactionDate = toDateOnly(transaction.transactionDate);
		const bookingDate = toDateOnly(transaction.bookingDate);
		const valueDate = toDateOnly(transaction.valueDate);
		const bookingDateFilled = transaction.bookingDateFilled === true;
		const valueDateFilled = transaction.valueDateFilled === true;
		const providerTransactionId = truncate(transaction.providerTransactionId, 255);
		const entryReference = truncate(transaction.entryReference, 255);
		const bankTransactionCode = truncate(transaction.bankTransactionCode, 64);
		const bankTransactionSubCode = truncate(transaction.bankTransactionSubCode, 64);
		const bankTransactionDescription = truncate(transaction.bankTransactionDescription, 255);
		const merchantLocation = normalizeBankTransactionLocation(transaction.counterpartyLocation);
		const transactionType = normalizeBankTransactionType({
			code: bankTransactionCode ?? undefined,
			subCode: bankTransactionSubCode ?? undefined,
			aspspName,
		});
		const merchantCategoryCode = truncate(transaction.merchantCategoryCode, 16);
		const hasBalanceAfter = Boolean(transaction.balanceAfterAmount && transaction.balanceAfterCurrency);
		const hasInstructedAmount = Boolean(transaction.instructedAmount && transaction.instructedCurrency);
		const hasExchangeRate = Boolean(transaction.exchangeRate && transaction.exchangeRateUnitCurrency);
		const instructedAmount = hasInstructedAmount ? (transaction.instructedAmount ?? null) : null;
		const instructedCurrency = hasInstructedAmount ? normalizeBankCode(transaction.instructedCurrency!) : null;
		const exchangeRate = hasExchangeRate ? (transaction.exchangeRate ?? null) : null;
		const exchangeRateUnitCurrency = hasExchangeRate
			? normalizeBankCode(transaction.exchangeRateUnitCurrency!)
			: null;
		const exchangeRateType = truncate(transaction.exchangeRateType, 16);
		const referenceNumber = truncate(transaction.referenceNumber, 255);
		const referenceNumberScheme = truncate(transaction.referenceNumberScheme, 32);
		const identityValues = {
			bankAccountId: bankAccount.id,
			entryReference,
			transactionDate,
			bookingDate,
			valueDate,
			bookingDateFilled,
			valueDateFilled,
			amount,
			currency,
			creditDebitIndicator,
			bankTransactionCode,
			bankTransactionSubCode,
			bankTransactionDescription,
			description,
			counterpartyName,
			merchantLocation,
			merchantCategoryCode,
			remittanceInformation,
			instructedAmount,
			instructedCurrency,
			exchangeRate,
			exchangeRateUnitCurrency,
			exchangeRateType,
			referenceNumber,
			referenceNumberScheme,
		};
		const stableIdentityGroupKey = createBankTransactionStableIdentityGroupKey(identityValues);
		const stableIdentityKey = createBankTransactionStableIdentityKey(identityValues, 1);
		const categoryInputHash = createBankTransactionCategorizationInputHash(
			toBankTransactionCategorizationInput({
				id: stableIdentityKey,
				transactionDate,
				bookingDate,
				valueDate,
				amount,
				currency,
				creditDebitIndicator,
				bankTransactionCode,
				bankTransactionSubCode,
				aspspName,
				description,
				counterpartyName,
				bankTransactionDescription,
				merchantCategoryCode,
				remittanceInformation,
				merchantLocation,
			}),
		);

		return {
			bankAccountId: bankAccount.id,
			providerTransactionId,
			entryReference,
			stableIdentityKey,
			stableIdentityGroupKey,
			transactionDate,
			bookingDate,
			valueDate,
			bookingDateFilled,
			valueDateFilled,
			amount,
			currency,
			creditDebitIndicator,
			transactionType,
			transactionStatus: truncate(transaction.status, 32),
			bankTransactionCode,
			bankTransactionSubCode,
			bankTransactionDescription,
			description,
			displayDescription,
			merchantKey,
			counterpartyName,
			counterpartyIban,
			merchantCategoryCode,
			remittanceInformation,
			merchantLocation,
			categoryInputHash,
			balanceAfterAmount: hasBalanceAfter ? transaction.balanceAfterAmount : null,
			balanceAfterCurrency: hasBalanceAfter ? normalizeBankCode(transaction.balanceAfterCurrency!) : null,
			instructedAmount,
			instructedCurrency,
			exchangeRate,
			exchangeRateUnitCurrency,
			exchangeRateType,
			referenceNumber,
			referenceNumberScheme,
		};
	}

	private getInsertedTransactionIds(raw: unknown): string[] {
		const rows: unknown[] = Array.isArray(raw) ? raw : [raw];
		return rows.flatMap((row) => {
			if (!row || typeof row !== 'object') return [];
			const {id, inserted} = row as {id?: unknown; inserted?: unknown};
			return typeof id === 'string' && inserted === true ? [id] : [];
		});
	}

	private toSignedAmount(amount: string, creditDebitIndicator: CreditDebitIndicator): string {
		const normalizedAmount = amount.trim();
		const isNegative = normalizedAmount.startsWith('-');
		const unsignedAmount = normalizedAmount.replace(/^[+-]/, '');

		if (creditDebitIndicator === 'DBIT' && !isNegative) return `-${unsignedAmount}`;
		if (creditDebitIndicator === 'CRDT' && isNegative) return unsignedAmount;
		return normalizedAmount;
	}
}

function toMatchRow(row: {
	amount: string;
	currency: string;
	bookingDate: string | null;
	valueDate: string | null;
	balanceAfterAmount?: string | null;
	entryReference: string | null;
	counterpartyName?: string | null;
	description?: string | null;
}): MatchIncomingRow {
	return {
		text: [row.counterpartyName, row.description].filter(Boolean).join(' ') || null,
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfterAmount ?? null,
		reference: row.entryReference,
	};
}

/** An imported row the owner is asked about, and the synced rows (by identity key, or id once stored) it may be. */
type ImportQuestion = {imported: BankTransaction; candidateKeys: string[]; candidateIds: string[]};

function isPendingStatus(status: string | null | undefined): boolean {
	return status?.trim().toUpperCase() === 'PDNG';
}
