import {Injectable, Logger} from '@nestjs/common';
import type {BankTransactionCategory} from '@wisp/contracts';
import {
	EntityManager,
	FindOptionsSelect,
	In,
	IsNull,
	Not,
	QueryDeepPartialEntity,
	QueryRunner,
	Raw,
	Repository,
} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import type {ConversionInputs} from '../amount-conversion/converted-amounts';
import {BankAccount} from '../bank-account.entity';
import type {CreditDebitIndicator} from '../bank-transaction-direction';
import {detectCurrencyExchangeMarker} from '../bank-transaction-financial-event';
import {BankTransactionLocation, normalizeBankTransactionLocation} from '../bank-transaction-location';
import {isPendingStatus, notPendingCriteria, sqlPending} from '../bank-transaction-row-rules';
import {normalizeBankTransactionType} from '../bank-transaction-type';
import {BankTransaction} from '../bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray, normalizeBankCode, toDateOnly, truncate} from '../banking.utils';
import {
	createBankTransactionCategorizationInputHash,
	toBankTransactionCategorizationInput,
} from '../categorization/bank-transaction-categorization-input';
import {isManualCategorySource} from '../categorization/bank-transaction-categorization.types';
import {manualCategoryValues, modelCategorizableSql, syncRecheckValues} from '../categorization/category-fields';
import {leaveEditedRowsOutOfUndo, lockOwnedTransactions} from '../corrections/correction-records';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {replaceDecidedSeriesPayments} from '../recurring/recurring-series-decisions';
import type {FinalSyncDays, SyncCoverage} from '../sync/sync-coverage';
import {type CarryRow, pickCarryTargets} from '../sync/sync-sweep';
import {BankTransactionTag} from '../tags/bank-transaction-tag.entity';
import {
	allocateNextBankTransactionStableIdentityKey,
	assignBankTransactionStableIdentityKeys,
	bankTransactionStableIdentityKeyRange,
	createBankTransactionStableIdentityGroupKey,
	createBankTransactionStableIdentityKey,
} from './bank-transaction-identity';
import {
	MATCH_WINDOW_DAYS,
	MatchOutcome,
	matchDay,
	matchFor,
	matchText,
	storedMatchCandidate,
	storedMatchRow,
} from './bank-transaction-matcher';
import {deriveBankTransactionTextColumns} from './bank-transaction-text-columns';
import {type ImportedRowQuestion, ImportedRowRecordsRegistry} from './imported-row-records';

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

const STORED_ROW_SELECT = {
	...BANK_TRANSACTION_IDENTITY_SELECT,
	categoryInputHash: true,
	categorySource: true,
	categoryStatus: true,
	importId: true,
} satisfies FindOptionsSelect<BankTransaction>;

export type ImportedTransactionsTarget = {
	importId: string;
	statementNumbering: string | null;
};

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

function hasOwnerEdits(edits: OwnerEdits): boolean {
	return Boolean(
		edits.category || edits.ownTransferOverride || edits.leftOutOfTotals || edits.note || edits.tagIds?.length,
	);
}

function ownerEditsOf(row: BankTransaction, tagIds: ReadonlyMap<string, string[]>): OwnerEdits {
	return {
		category: isManualCategorySource(row.categorySource) ? row.category : null,
		ownTransferOverride: row.ownTransferOverride,
		leftOutOfTotals: row.leftOutOfTotals,
		note: row.note,
		tagIds: tagIds.get(row.id) ?? [],
	};
}

function categoryInputHashOf(row: BankTransaction, bankName: string | null): string {
	return createBankTransactionCategorizationInputHash(
		toBankTransactionCategorizationInput({...row, aspspName: bankName}),
	);
}

function isWithinSyncCoverage(day: string | null | undefined, coverage: SyncCoverage | null): boolean {
	return Boolean(coverage && day && day >= coverage.from && day <= coverage.through);
}

function ownedBankAccountIs(bankAccountId: BankAccount['id'], ownerId: Account['id']) {
	return Raw((column) => `${column} = :bankAccountId AND ${ownedBankAccountSql(':ownerId', column)}`, {
		bankAccountId,
		ownerId,
	});
}

function bookedWithinMatchWindow(days: readonly string[]) {
	return Raw(
		(column) =>
			`COALESCE(${column}, "valueDate") BETWEEN (:from)::date - ${MATCH_WINDOW_DAYS} AND (:to)::date + ${MATCH_WINDOW_DAYS}`,
		{from: days[0], to: days.at(-1)},
	);
}

async function updateOwnedTransaction(
	repository: Repository<BankTransaction>,
	ownerId: Account['id'],
	transactionId: string,
	values: QueryDeepPartialEntity<BankTransaction>,
	guardSql: string,
): Promise<boolean> {
	const result = await repository
		.createQueryBuilder()
		.update()
		.set(values)
		.where('id = :id', {id: transactionId})
		.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
		.andWhere(guardSql)
		.execute();
	return (result.affected ?? 0) > 0;
}

export async function findTagIds(
	manager: EntityManager,
	transactionIds: readonly string[],
): Promise<Map<string, string[]>> {
	const tagIds = new Map<string, string[]>();
	if (transactionIds.length === 0) return tagIds;
	const rows = await manager
		.getRepository(BankTransactionTag)
		.createQueryBuilder('tagged')
		.select(['tagged.transactionId', 'tagged.tagId'])
		.where('tagged.transactionId = ANY(:transactionIds::uuid[])', {transactionIds})
		.orderBy('tagged.tagId')
		.getMany();
	for (const {transactionId, tagId} of rows) tagIds.set(transactionId, [...(tagIds.get(transactionId) ?? []), tagId]);
	return tagIds;
}

type CounterpartRow = Pick<BankTransaction, 'ownTransferCounterpartId'>;

type SweepImportedRowsResult = {
	recomputeIds: string[];
};

const PENDING_ROW_SQL = sqlPending();
const PENDING_ROW_START_SQL = 'LEAST("transactionDate", "bookingDate", "valueDate")';

type PersistTransactionsResult = {
	transactionsAdded: number;
	persistedTransactionIds: string[];
	takenOverImportedIds: string[];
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
	bookingDateFilled?: boolean;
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

type SyncedRowsWrite = {
	repository: Repository<BankTransaction>;
	ownerId: Account['id'];
	bankAccount: BankAccount;
	bankName: string;
	syncCoverage: SyncCoverage | null;
};

type ImportTakeover = {
	takenOverIds: string[];
	adoptedTwins: BankTransaction[];
	questions: Map<string, ImportQuestion>;
};

function nothingTakenOver(): ImportTakeover {
	return {takenOverIds: [], adoptedTwins: [], questions: new Map()};
}

function countByGroup(rows: ReadonlyArray<{stableIdentityGroupKey: string}>): Map<string, number> {
	const counts = new Map<string, number>();
	for (const {stableIdentityGroupKey} of rows) {
		counts.set(stableIdentityGroupKey, (counts.get(stableIdentityGroupKey) ?? 0) + 1);
	}
	return counts;
}

function keepPendingOffImportedRows(
	identified: BankTransactionValues[],
	incoming: BankTransactionValues[],
	stored: readonly BankTransaction[],
	occupiedKeys: ReadonlySet<string>,
): BankTransactionValues[] {
	const importedByKey = new Map(
		stored.flatMap((row) => (row.importId ? [[row.stableIdentityKey, row] as const] : [])),
	);
	const kept = new Set<BankTransaction>();
	let values = identified;
	for (;;) {
		const blocked = values.flatMap((value) => {
			const row = isPendingStatus(value.transactionStatus) && importedByKey.get(value.stableIdentityKey);
			return row ? [row] : [];
		});
		if (blocked.length === 0) return values;
		blocked.forEach((row) => kept.add(row));
		values = assignBankTransactionStableIdentityKeys(
			incoming,
			stored.filter((row) => !kept.has(row)),
			new Set([...occupiedKeys, ...[...kept].map(({stableIdentityKey}) => stableIdentityKey)]),
		);
	}
}

function exchangeMarkerKeysOf(bankAccount: BankAccount, values: readonly BankTransactionValues[]): string[] {
	return values
		.filter((value) =>
			detectCurrencyExchangeMarker({
				accountCurrency: bankAccount.currency,
				transactionCurrency: value.currency,
				creditDebitIndicator: value.creditDebitIndicator,
				description: value.description,
				bankTransactionCode: value.bankTransactionCode,
				bankTransactionSubCode: value.bankTransactionSubCode,
				bankTransactionDescription: value.bankTransactionDescription,
			}),
		)
		.map(({stableIdentityKey}) => stableIdentityKey);
}

const stampedRowsByTransaction = new WeakMap<QueryRunner, number>();

function listedOrderCreatedAt(repository: Pick<Repository<BankTransaction>, 'manager'>, count: number) {
	const runner = repository.manager.queryRunner;
	const first = runner ? (stampedRowsByTransaction.get(runner) ?? 0) : 0;
	if (runner) stampedRowsByTransaction.set(runner, first + count);
	return Array.from({length: count}, (_, index) => () => `now() - interval '${first + index} microseconds'`);
}

@Injectable()
export class BankTransactionPersistenceService {
	private readonly logger = new Logger(BankTransactionPersistenceService.name);

	constructor(private readonly importedRowRecords: ImportedRowRecordsRegistry) {}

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
				const rows = await repository.find({
					select: {stableIdentityKey: true},
					where: {bankAccountId: ownedBankAccountIs(bankAccountId, ownerId), stableIdentityKey: In(keys)},
				});
				for (const {stableIdentityKey} of rows) occupied.add(stableIdentityKey);
			}
			ranges = candidates.flatMap(({groupKey, needed, first, count, keys}) => {
				const stillNeeded = needed - keys.filter((key) => !occupied.has(key)).length;
				return stillNeeded > 0 ? [{groupKey, needed: stillNeeded, first: first + count, count: count * 2}] : [];
			});
		}
		return occupied;
	}

	async persistTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		transactions: readonly BankTransactionInput[],
		bankName: string,
		syncCoverage: SyncCoverage | null,
	): Promise<PersistTransactionsResult> {
		const write: SyncedRowsWrite = {repository, ownerId, bankAccount, bankName, syncCoverage};
		const incoming = transactions.map((transaction) =>
			this.toBankTransactionValues(bankAccount, transaction, bankName),
		);
		const stored = await this.findStoredRows(write, incoming);
		const occupiedKeys = await this.findOccupiedKeysOfSyncedGroups(write, incoming, stored);
		const identified = assignBankTransactionStableIdentityKeys(incoming, stored, occupiedKeys);
		const values = keepPendingOffImportedRows(identified, incoming, stored, occupiedKeys);
		const hasImportedRows = await this.lockImportsOfAccount(write);
		const takeover = hasImportedRows ? await this.adoptImportedTwins(write, values, stored) : nothingTakenOver();
		const previousRows = [...stored, ...takeover.adoptedTwins];
		const exchangeMarkerKeys = exchangeMarkerKeysOf(bankAccount, values);
		const {insertedIds, writtenIds} = await this.upsertRows(write, values, exchangeMarkerKeys);
		if (hasImportedRows) await this.settleTakeover(write, takeover, writtenIds);
		await this.recheckChangedCategories(write, previousRows, values);
		return {
			transactionsAdded: insertedIds.length,
			persistedTransactionIds: await this.findPersistedIds(write, values),
			takenOverImportedIds: takeover.takenOverIds,
			previousRows,
		};
	}

	private findStoredRows(
		{repository, bankAccount}: SyncedRowsWrite,
		incoming: readonly BankTransactionValues[],
	): Promise<BankTransaction[]> {
		const stableIdentityGroupKeys = [
			...new Set(incoming.map(({stableIdentityGroupKey}) => stableIdentityGroupKey)),
		];
		const entryReferences = [
			...new Set(incoming.flatMap(({entryReference}) => (entryReference?.trim() ? [entryReference] : []))),
		];
		return repository.find({
			select: {...STORED_ROW_SELECT, financialEventType: true},
			where: entryReferences.length
				? [
						{bankAccountId: bankAccount.id, stableIdentityGroupKey: In(stableIdentityGroupKeys)},
						{bankAccountId: bankAccount.id, entryReference: In(entryReferences)},
					]
				: {bankAccountId: bankAccount.id, stableIdentityGroupKey: In(stableIdentityGroupKeys)},
		});
	}

	private findOccupiedKeysOfSyncedGroups(
		{repository, ownerId, bankAccount}: SyncedRowsWrite,
		incoming: readonly BankTransactionValues[],
		stored: readonly BankTransaction[],
	): Promise<Set<string>> {
		const newRowsByGroup = countByGroup(incoming);
		const storedRowsByGroup = countByGroup(stored);
		return this.findOccupiedTransactionIdentityKeys(
			repository,
			ownerId,
			bankAccount.id,
			[...newRowsByGroup].map(([groupKey, newRows]) => ({
				groupKey,
				newRows,
				storedRows: storedRowsByGroup.get(groupKey) ?? 0,
			})),
		);
	}

	private async lockImportsOfAccount({repository, ownerId, bankAccount}: SyncedRowsWrite): Promise<boolean> {
		const importedRows = await repository
			.createQueryBuilder('transaction')
			.select('DISTINCT transaction.importId', 'importId')
			.where('transaction.bankAccountId = :bankAccountId', {bankAccountId: bankAccount.id})
			.andWhere('transaction.importId IS NOT NULL')
			.getRawMany<{importId: string}>();
		await this.importedRowRecords.records.lockImports(
			repository.manager,
			ownerId,
			importedRows.map(({importId}) => importId),
		);
		return importedRows.length > 0;
	}

	private async upsertRows(
		{repository}: SyncedRowsWrite,
		values: readonly BankTransactionValues[],
		exchangeMarkerKeys: readonly string[],
	): Promise<{insertedIds: string[]; writtenIds: Set<string>}> {
		const conflictColumns = ['bankAccountId', 'stableIdentityKey'];
		const overwriteColumns = Object.keys(values[0]).filter((column) => !conflictColumns.includes(column));
		const createdAt = listedOrderCreatedAt(repository, values.length);
		const result = await repository
			.createQueryBuilder()
			.insert()
			.into(BankTransaction)
			.values(values.map((value, position) => ({...value, createdAt: createdAt[position]})))
			.orUpdate(overwriteColumns, conflictColumns, {
				overwriteCondition: {
					where: exchangeMarkerKeys.length
						? '("bank_transactions"."categoryStatus" IS DISTINCT FROM :processingStatus OR EXCLUDED."stableIdentityKey" IN (:...exchangeMarkerKeys))'
						: '"bank_transactions"."categoryStatus" IS DISTINCT FROM :processingStatus',
					parameters: {processingStatus: 'PROCESSING', exchangeMarkerKeys},
				},
			})
			// PostgreSQL: `xmax` is 0 only on a freshly inserted row version.
			.returning('"id", ("xmax" = 0) AS "inserted"')
			// TypeORM: rows the overwrite condition skips are missing from RETURNING, which `updateEntity` merges back by position.
			.updateEntity(false)
			.execute();
		return {
			insertedIds: this.getInsertedTransactionIds(result.raw),
			writtenIds: new Set((result.raw as Array<{id: string}>).map(({id}) => id)),
		};
	}

	private async settleTakeover(
		{repository, ownerId, bankAccount}: SyncedRowsWrite,
		{takenOverIds, questions}: ImportTakeover,
		writtenIds: ReadonlySet<string>,
	): Promise<void> {
		const adoptedIds = takenOverIds.filter((id) => writtenIds.has(id));
		for (const ids of chunkArray(adoptedIds, BATCH_WRITE_CHUNK_SIZE)) {
			await repository.update({id: In(ids)}, {importId: null, statementNumbering: null});
		}
		await this.recordImportQuestions(repository, ownerId, bankAccount.id, questions, adoptedIds);
	}

	private async recheckChangedCategories(
		{repository, ownerId, bankAccount, bankName}: SyncedRowsWrite,
		previousRows: readonly BankTransaction[],
		values: readonly BankTransactionValues[],
	): Promise<void> {
		const valueByKey = new Map(values.map((value) => [value.stableIdentityKey, value]));
		const recheckIds = previousRows.flatMap((row) => {
			const value = valueByKey.get(row.stableIdentityKey);
			const hasSameInput =
				row.categoryInputHash !== null && categoryInputHashOf(row, bankName) === value?.categoryInputHash;
			return value && !hasSameInput ? [row.id] : [];
		});
		for (const ids of chunkArray(recheckIds, BATCH_WRITE_CHUNK_SIZE)) {
			await repository
				.createQueryBuilder()
				.update(BankTransaction)
				.set(syncRecheckValues())
				.where('"bankAccountId" = :bankAccountId', {bankAccountId: bankAccount.id})
				.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
				.andWhere('id IN (:...ids)', {ids})
				.andWhere(modelCategorizableSql())
				.andWhere('"categoryStatus" IN (:...recheckStatuses)', {
					recheckStatuses: ['COMPLETED', 'FAILED', 'SKIPPED', 'NOT_APPLICABLE'],
				})
				.execute();
		}
	}

	private async findPersistedIds(
		{repository, bankAccount}: SyncedRowsWrite,
		values: readonly BankTransactionValues[],
	): Promise<string[]> {
		const rows = await repository.find({
			select: {id: true},
			where: {
				bankAccountId: bankAccount.id,
				stableIdentityKey: In(values.map(({stableIdentityKey}) => stableIdentityKey)),
			},
		});
		return rows.map(({id}) => id);
	}

	async insertImportedTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		transactions: readonly BankTransactionInput[],
		bankName: string | null,
		{importId, statementNumbering}: ImportedTransactionsTarget,
	): Promise<{insertedTransactionIds: string[]}> {
		const unassignedTransactionValues = transactions.map((transaction) =>
			this.toBankTransactionValues(bankAccount, transaction, bankName),
		);
		const newRowsByGroup = countByGroup(unassignedTransactionValues);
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

	private async adoptImportedTwins(
		{repository, bankAccount, syncCoverage}: SyncedRowsWrite,
		transactionValues: readonly BankTransactionValues[],
		existingTransactions: readonly BankTransaction[],
	): Promise<ImportTakeover> {
		const existingByIdentity = new Map(
			existingTransactions.flatMap((transaction) =>
				transaction.stableIdentityKey ? [[transaction.stableIdentityKey, transaction] as const] : [],
			),
		);
		const takenOverIds = new Set<string>();
		const adoptedTwins: BankTransaction[] = [];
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
		if (days.length === 0) return {takenOverIds: [...takenOverIds], adoptedTwins, questions};
		days.sort();

		const imported = await repository.find({
			select: {
				...STORED_ROW_SELECT,
				balanceAfterAmount: true,
				counterpartyIban: true,
				createdAt: true,
			},
			where: {
				bankAccountId: bankAccount.id,
				importId: Not(IsNull()),
				bookingDate: bookedWithinMatchWindow(days),
			},
		});
		const candidates = imported.filter(({id}) => !takenOverIds.has(id));
		const ask = (transaction: BankTransaction, candidate: {key?: string; id?: string}) => {
			const day = matchDay(transaction);
			if (isWithinSyncCoverage(day, syncCoverage)) return;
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
		const {outcomes} = matchFor('syncTakeover', toAdopt.map(storedMatchRow), candidates.map(storedMatchCandidate));
		for (const [index, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'matched') continue;
			const value = toAdopt[index];
			const twin = candidatesById.get(outcome.existingId)!;
			await repository.update(
				{id: twin.id},
				{stableIdentityKey: value.stableIdentityKey, stableIdentityGroupKey: value.stableIdentityGroupKey},
			);
			adoptedTwins.push({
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
		const left = candidates.filter(({id}) => !takenOverIds.has(id));
		if (continued.length > 0 && left.length > 0) {
			const {outcomes: continuedOutcomes} = matchFor(
				'syncContinuedPayment',
				continued.map(({value}) => storedMatchRow(value)),
				left.map(storedMatchCandidate),
			);
			for (const [index, outcome] of continuedOutcomes.entries()) {
				for (const id of candidateIdsOf(outcome))
					ask(candidatesById.get(id)!, {id: continued[index].stored.id});
			}
		}
		return {takenOverIds: [...takenOverIds], adoptedTwins, questions};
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

	async sweepImportedRows(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccount: BankAccount,
		finalDays: FinalSyncDays,
		bankName: string,
		takenOverIds: readonly string[],
	): Promise<SweepImportedRowsResult> {
		const records = this.importedRowRecords.records;
		const rowsOnFinalDays = await repository
			.createQueryBuilder('transaction')
			.select('transaction.id', 'id')
			.addSelect('transaction.importId', 'importId')
			.where('transaction.bankAccountId = :bankAccountId', {bankAccountId: bankAccount.id})
			.andWhere(ownedBankAccountSql(':ownerId', '"transaction"."bankAccountId"'), {ownerId})
			.andWhere('transaction.importId IS NOT NULL')
			.andWhere(`NOT (${PENDING_ROW_SQL})`)
			.andWhere(
				'COALESCE(transaction.bookingDate, transaction.valueDate) BETWEEN (:from)::date AND (:through)::date',
				{
					from: finalDays.from,
					through: finalDays.through,
				},
			)
			.andWhere('NOT (transaction.id = ANY(:takenOverIds::uuid[]))', {takenOverIds})
			.getRawMany<{id: string; importId: string}>();
		if (rowsOnFinalDays.length === 0) return {recomputeIds: []};
		const importIds = await records.lockImports(repository.manager, ownerId, [
			...new Set(rowsOnFinalDays.map(({importId}) => importId)),
		]);
		const kept = await records.findKeptByOwner(
			repository.manager,
			ownerId,
			rowsOnFinalDays.map(({id}) => id),
		);
		const toRemove = rowsOnFinalDays.filter(({id, importId}) => importIds.has(importId) && !kept.has(id));
		if (toRemove.length === 0) return {recomputeIds: []};
		const removed = await repository.find({
			// TypeORM: a relation filter joins outer, and PostgreSQL cannot lock an outer join's nullable side.
			where: {
				id: In(toRemove.map(({id}) => id)),
				importId: In([...importIds]),
				bankAccountId: ownedBankAccountIs(bankAccount.id, ownerId),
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
						...notPendingCriteria(),
						bookingDate: bookedWithinMatchWindow(days),
					},
				})
			: [];
		const toCarryRow = (row: BankTransaction): CarryRow => ({
			id: row.id,
			amount: row.amount,
			currency: row.currency,
			bookingDate: row.bookingDate,
			valueDate: row.valueDate,
			text: matchText(row.counterpartyName, row.description),
		});
		const tagIds = await findTagIds(repository.manager, ids);
		const editsOf = (row: BankTransaction): OwnerEdits | null => {
			const edits = ownerEditsOf(row, tagIds);
			return hasOwnerEdits(edits) ? edits : null;
		};
		const withEdits = removed.filter((row) => editsOf(row));
		const targets = pickCarryTargets(withEdits.map(toCarryRow), pool.map(toCarryRow));
		const chosen = new Set([...targets.values()].filter((id): id is string => id !== null));
		for (const [id, target] of pickCarryTargets(
			removed.filter((row) => !editsOf(row)).map(toCarryRow),
			pool.filter(({id}) => !chosen.has(id)).map(toCarryRow),
		))
			targets.set(id, target);
		await lockOwnedTransactions(
			repository.manager,
			ownerId,
			withEdits.flatMap(({id}) => targets.get(id) ?? []),
		);
		const recomputeIds: string[] = [];
		let moved = 0;
		for (const row of withEdits) {
			const target = targets.get(row.id);
			if (!target) continue;
			const applied = await this.applyOwnerEdits(repository, ownerId, target, editsOf(row)!, bankName);
			if (Object.values(applied).some(Boolean)) moved += 1;
			if (applied.ownTransferOverride) recomputeIds.push(target);
		}

		await replaceDecidedSeriesPayments(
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
			const result = await repository
				.createQueryBuilder()
				.delete()
				.where('"id" IN (:...ids)', {ids: chunk})
				.returning('"ownTransferCounterpartId"')
				.execute();
			formerCounterpartIds.push(
				...(result.raw as CounterpartRow[]).flatMap(
					({ownTransferCounterpartId}) => ownTransferCounterpartId ?? [],
				),
			);
		}
		this.logger.log(
			`Sync removed ${removed.length} imported row(s) it never sent on days it is final for, from ${new Set(removed.map(({importId}) => importId)).size} import(s); edits moved for ${moved}.`,
		);
		return {recomputeIds: [...new Set([...formerCounterpartIds, ...recomputeIds])]};
	}

	async joinImportedRows(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		imported: BankAccount,
		synced: BankAccount,
		bankName: string,
		syncCoverage: SyncCoverage | null,
	): Promise<void> {
		const rows = await repository.find({
			// TypeORM: a relation filter joins outer, and PostgreSQL cannot lock an outer join's nullable side.
			where: {
				bankAccountId: ownedBankAccountIs(imported.id, ownerId),
			},
			order: {bookingDate: 'ASC', id: 'ASC'},
			lock: {mode: 'pessimistic_write'},
		});
		if (rows.length === 0) return;
		const days = rows.flatMap((row) => matchDay(row) ?? []).sort();
		const bankRows = days.length
			? await repository.find({
					select: {...BANK_TRANSACTION_IDENTITY_SELECT, balanceAfterAmount: true, createdAt: true},
					where: {
						bankAccountId: ownedBankAccountIs(synced.id, ownerId),
						importId: IsNull(),
						...notPendingCriteria(),
						bookingDate: bookedWithinMatchWindow(days),
					},
				})
			: [];
		const {outcomes} = matchFor('syncJoin', bankRows.map(storedMatchRow), rows.map(storedMatchCandidate));

		const tagIds = await findTagIds(
			repository.manager,
			rows.map(({id}) => id),
		);
		const replaced = new Map<string, string>();
		for (const [index, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'matched') continue;
			const row = rows.find(({id}) => id === outcome.existingId)!;
			const edits = ownerEditsOf(row, tagIds);
			if (hasOwnerEdits(edits))
				await this.applyOwnerEdits(repository, ownerId, bankRows[index].id, edits, bankName);
			replaced.set(row.id, bankRows[index].id);
		}
		if (replaced.size > 0) {
			await replaceDecidedSeriesPayments(repository.manager, ownerId, imported.id, replaced);
			await this.importedRowRecords.records.recordTakenOver(repository.manager, ownerId, imported.id, [
				...replaced.keys(),
			]);
			for (const chunk of chunkArray([...replaced.keys()], BATCH_WRITE_CHUNK_SIZE)) {
				await repository
					.createQueryBuilder()
					.delete()
					.where('"id" IN (:...ids)', {ids: chunk})
					.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
					.execute();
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
			await rawQuery(
				repository.manager,
				`UPDATE "bank_transactions" row
				SET "bankAccountId" = $1, "stableIdentityGroupKey" = moved."groupKey", "stableIdentityKey" = moved."key",
					"updatedAt" = CURRENT_TIMESTAMP
				FROM unnest($2::uuid[], $3::varchar[], $4::varchar[]) AS moved("id", "groupKey", "key")
				WHERE row."id" = moved."id" AND row."bankAccountId" = $5
					AND ${ownedBankAccountSql('$6', 'row."bankAccountId"')}`,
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
				if (!row?.importId || isWithinSyncCoverage(day, syncCoverage)) return [];
				return [{imported: {...row, bankAccountId: synced.id}, candidateIds: [bankRows[index].id]}];
			});
		});
		if (asking.length > 0) {
			await this.importedRowRecords.records.askAbout(repository.manager, ownerId, synced.id, asking);
		}
	}

	async applyOwnerEdits(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		transactionId: string,
		edits: OwnerEdits,
		bankName: string | null,
	): Promise<AppliedOwnerEdits> {
		const applied = {category: false, ownTransferOverride: false, leftOutOfTotals: false, note: false, tags: false};
		if (edits.category) {
			const target = await repository.findOneBy({
				id: transactionId,
				bankAccount: {bankConnection: {accountId: ownerId}},
			});
			if (target && !isManualCategorySource(target.categorySource)) {
				applied.category = await updateOwnedTransaction(
					repository,
					ownerId,
					transactionId,
					manualCategoryValues(
						edits.category as BankTransactionCategory,
						categoryInputHashOf(target, bankName),
					),
					`"categorySource" IS DISTINCT FROM 'MANUAL'`,
				);
			}
		}
		if (edits.ownTransferOverride) {
			applied.ownTransferOverride = await updateOwnedTransaction(
				repository,
				ownerId,
				transactionId,
				{ownTransferOverride: edits.ownTransferOverride},
				`"ownTransferOverride" IS NULL`,
			);
		}
		if (edits.leftOutOfTotals) {
			applied.leftOutOfTotals = await updateOwnedTransaction(
				repository,
				ownerId,
				transactionId,
				{leftOutOfTotals: true},
				`NOT "leftOutOfTotals"`,
			);
		}
		if (edits.note) {
			applied.note = await updateOwnedTransaction(
				repository,
				ownerId,
				transactionId,
				{note: edits.note},
				`"note" IS NULL`,
			);
		}
		if (edits.tagIds?.length) {
			const added = await rawQuery(
				repository.manager,
				`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
				SELECT transaction."id", tag."id"
				FROM "bank_transactions" transaction
				JOIN "tags" tag ON tag."accountId" = $2
				WHERE transaction."id" = $1 AND ${ownedBankAccountSql('$2', 'transaction."bankAccountId"')}
					AND tag."id" = ANY($3::uuid[])
				ON CONFLICT DO NOTHING
				RETURNING "tagId"`,
				[transactionId, ownerId, edits.tagIds],
			);
			applied.tags = added.rows.length > 0;
		}
		if (hasOwnerEdits(edits)) await leaveEditedRowsOutOfUndo(repository.manager, ownerId, [transactionId]);
		return applied;
	}

	async findPendingTransactionStarts(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountIds: readonly string[],
	): Promise<Map<string, string>> {
		if (bankAccountIds.length === 0) return new Map();
		const rows = await repository
			.createQueryBuilder('transaction')
			.select('transaction.bankAccountId', 'bankAccountId')
			.addSelect(`to_char(MIN(${PENDING_ROW_START_SQL}), 'YYYY-MM-DD')`, 'start')
			.where('transaction.bankAccountId IN (:...bankAccountIds)', {bankAccountIds})
			.andWhere(ownedBankAccountSql(':ownerId', '"transaction"."bankAccountId"'), {ownerId})
			.andWhere(PENDING_ROW_SQL)
			.groupBy('transaction.bankAccountId')
			.getRawMany<{bankAccountId: string; start: string | null}>();
		return new Map(rows.flatMap(({bankAccountId, start}) => (start ? [[bankAccountId, start] as const] : [])));
	}

	async removeUnreturnedPendingTransactions(
		repository: Repository<BankTransaction>,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		returnedTransactionIds: readonly string[],
		coveredFrom: string | null,
	): Promise<string[]> {
		const result = await repository
			.createQueryBuilder()
			.delete()
			.where('"bankAccountId" = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
			.andWhere(PENDING_ROW_SQL)
			.andWhere('NOT ("id" = ANY(:returnedTransactionIds::uuid[]))', {returnedTransactionIds})
			.andWhere(
				`((:coveredFrom)::date IS NULL OR COALESCE(${PENDING_ROW_START_SQL}, (:coveredFrom)::date) >= (:coveredFrom)::date)`,
				{coveredFrom},
			)
			.returning('"ownTransferCounterpartId"')
			.execute();
		return (result.raw as CounterpartRow[]).flatMap(({ownTransferCounterpartId}) =>
			ownTransferCounterpartId ? [ownTransferCounterpartId] : [],
		);
	}

	private toBankTransactionValues(
		bankAccount: BankAccount,
		transaction: BankTransactionInput,
		bankName: string | null,
	) {
		const creditDebitIndicator = transaction.creditDebitIndicator;
		const amount = this.toSignedAmount(transaction.amount, creditDebitIndicator);
		const currency = normalizeBankCode(transaction.currency);
		const description = truncate(transaction.description, 500);
		const counterpartyName = truncate(transaction.counterpartyName, 255);
		const counterpartyIban = transaction.counterpartyIban ?? null;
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
			aspspName: bankName,
		});
		const {displayDescription, merchantKey} = deriveBankTransactionTextColumns({
			description,
			counterpartyName,
			transactionType,
			creditDebitIndicator,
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
				aspspName: bankName,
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

type ImportQuestion = ImportedRowQuestion & {candidateKeys: string[]};
