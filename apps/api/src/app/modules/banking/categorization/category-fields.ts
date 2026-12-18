import type {
	BankTransactionCategorizationSource,
	BankTransactionCategorizationStatus,
	BankTransactionCategory,
} from '@wisp/contracts';

import type {BankTransaction} from '../bank-transaction.entity';
import type {BankTransactionCategorizationSearchTrace} from './bank-transaction-categorization.types';
import {CLAIMABLE_CATEGORIZATION_STATUSES, isManualCategorySource} from './bank-transaction-categorization.types';

/**
 * The one place that decides whether automation may categorize a row and that builds every write of a row's category
 * fields. Each rule comes as a code predicate and a SQL condition; `test/e2e/banking/category-fields.e2e.spec.ts` pins
 * the two equal.
 */

export type CategoryFieldsUpdate = {
	category?: BankTransactionCategory | null;
	categoryStatus?: BankTransactionCategorizationStatus;
	categorySource?: BankTransactionCategorizationSource | null;
	categoryConfidence?: string | null;
	categoryAppliedInputHash?: string | null;
	categoryProvider?: string | null;
	categoryModel?: string | null;
	categoryPromptVersion?: string | null;
	categorySearchTrace?: BankTransactionCategorizationSearchTrace | null;
	categorySuggestions?: BankTransactionCategory[] | null;
	categoryUpdatedAt?: Date;
	categoryLastError?: string | null;
	categoryWaitingUntil?: string | null;
	categoryRerunAt?: Date | null;
};

export type CategoryEligibilityRow = Partial<
	Pick<BankTransaction, 'categorySource' | 'financialEventType' | 'ownTransferEvidence'>
>;

const column = (alias: string | undefined, name: string) => (alias ? `${alias}."${name}"` : `"${name}"`);

/**
 * A payment to or from a counterparty: neither an own transfer, which the own-transfer rule categorizes, nor a
 * financial event such as a currency exchange, which has no category. Only these rows are for the model or count as
 * history.
 */
export function isCounterpartyPayment(row: CategoryEligibilityRow): boolean {
	return row.ownTransferEvidence == null && row.financialEventType == null;
}

/** SQL for {@link isCounterpartyPayment}; `alias` qualifies the columns in a select, updates use bare names. */
export function counterpartyPaymentSql(alias?: string): string {
	return `(${column(alias, 'ownTransferEvidence')} IS NULL AND ${column(alias, 'financialEventType')} IS NULL)`;
}

/**
 * Whether automation (the model or a history follow-up) may set this row's category: a counterparty payment whose
 * category the owner did not set. Every AI boundary checks it: enqueue, reconciliation, claim, renewal and completion.
 */
export function isModelCategorizable(row: CategoryEligibilityRow): boolean {
	return !isManualCategorySource(row.categorySource) && isCounterpartyPayment(row);
}

export function modelCategorizableSql(alias?: string): string {
	return `(${column(alias, 'categorySource')} IS DISTINCT FROM 'MANUAL' AND ${counterpartyPaymentSql(alias)})`;
}

/**
 * How long a PROCESSING claim holds before another worker may take the row. The pipeline renews its claims before
 * every provider call after the first, so this only has to outlast one row group (up to two 90 s API calls and a
 * 10 s web search between them) with the database work around it. A worker that died leaves its rows for the next sweep after this.
 */
const STALE_PROCESSING_AFTER_MS = 15 * 60 * 1000;

/** `alias` qualifies the columns in a select; updates use bare column names. */
export function claimableCondition(
	alias?: string,
	statuses: readonly string[] = CLAIMABLE_CATEGORIZATION_STATUSES,
): {sql: string; parameters: Record<string, unknown>} {
	const status = column(alias, 'categoryStatus');
	const updatedAt = column(alias, 'categoryUpdatedAt');
	return {
		sql: `(${status} IN (:...claimableStatuses) OR (${status} = :processingStatus AND (${updatedAt} IS NULL OR ${updatedAt} < :staleBefore)))`,
		parameters: {
			claimableStatuses: statuses,
			processingStatus: 'PROCESSING',
			staleBefore: new Date(Date.now() - STALE_PROCESSING_AFTER_MS),
		},
	};
}

/** Every category field a reset clears; status and timestamp are set by the reset itself. */
const CLEARED_CATEGORY_FIELDS = {
	category: null,
	categorySource: null,
	categoryConfidence: null,
	categoryAppliedInputHash: null,
	categoryProvider: null,
	categoryModel: null,
	categoryPromptVersion: null,
	categorySearchTrace: null,
	categorySuggestions: null,
	categoryLastError: null,
	categoryWaitingUntil: null,
	categoryRerunAt: null,
} as const satisfies CategoryFieldsUpdate;

const STORED_CATEGORY_FIELDS = [
	...(Object.keys(CLEARED_CATEGORY_FIELDS) as (keyof typeof CLEARED_CATEGORY_FIELDS)[]),
	'categoryStatus',
	'categoryInputHash',
	'categoryUpdatedAt',
] as const;

/** Everything categorization stores on a row, for an undo to put back. */
export type StoredCategoryFields = Pick<BankTransaction, (typeof STORED_CATEGORY_FIELDS)[number]>;

export function storedCategoryFields(row: BankTransaction): StoredCategoryFields {
	return Object.fromEntries(STORED_CATEGORY_FIELDS.map((field) => [field, row[field]])) as StoredCategoryFields;
}

/**
 * The SET list that puts an earlier state back, from a record of `bank_transactions` columns aliased `earlier`. A row
 * the model was working on waits for it again, as its answer may have been refused since. A row whose input a sync
 * changed since keeps the new input's hash and is rechecked, as the sync would have done.
 */
export function restoredCategorySql({
	current,
	earlier,
	inputChanged,
}: {
	current: string;
	earlier: string;
	/** A SQL condition. */
	inputChanged: string;
}): string {
	const was = (name: keyof StoredCategoryFields) => column(earlier, name);
	const waits = `(${was('categoryStatus')} = 'PROCESSING' OR (${inputChanged} AND ${modelCategorizableSql(earlier)}))`;
	return [
		...Object.keys(CLEARED_CATEGORY_FIELDS).map((field) => `"${field}" = ${column(earlier, field)}`),
		`"categoryStatus" = CASE WHEN ${waits} THEN 'PENDING' ELSE ${was('categoryStatus')} END`,
		`"categoryUpdatedAt" = CASE WHEN ${waits} THEN now() ELSE ${was('categoryUpdatedAt')} END`,
		`"categoryInputHash" = CASE WHEN ${inputChanged} THEN ${column(current, 'categoryInputHash')} ELSE ${was('categoryInputHash')} END`,
	].join(', ');
}

type ResetStatus = Extract<BankTransactionCategorizationStatus, 'PENDING' | 'NOT_APPLICABLE'>;

/**
 * The SET list of a raw SQL update that clears the category and its provenance: PENDING sends the row back to the
 * model, NOT_APPLICABLE takes it out of categorization. Every reset stamps `categoryUpdatedAt`.
 */
export function categoryResetSql(categoryStatus: ResetStatus): string {
	const cleared = Object.keys(CLEARED_CATEGORY_FIELDS).map((field) => `"${field}" = NULL`);
	return [...cleared, `"categoryStatus" = '${categoryStatus}'`, `"categoryUpdatedAt" = now()`].join(', ');
}

export function manualCategoryValues(
	category: BankTransactionCategory,
	inputHash: string,
): CategoryFieldsUpdate & {categoryInputHash: string} {
	return {
		...CLEARED_CATEGORY_FIELDS,
		category,
		categoryStatus: 'COMPLETED',
		categorySource: 'MANUAL',
		categoryInputHash: inputHash,
		categoryAppliedInputHash: inputHash,
		categoryUpdatedAt: new Date(),
	};
}

/** The `categoryAppliedInputHash` value is a TypeORM raw-SQL setter. */
export function historyCategoryValues(
	category: BankTransactionCategory,
	provider: string,
	promptVersion: string,
): Omit<CategoryFieldsUpdate, 'categoryAppliedInputHash'> & {categoryAppliedInputHash: () => string} {
	return {
		...CLEARED_CATEGORY_FIELDS,
		category,
		categoryConfidence: '1',
		categoryProvider: provider,
		categoryPromptVersion: promptVersion,
		categoryStatus: 'COMPLETED',
		categorySource: 'HISTORY',
		categoryAppliedInputHash: () => '"categoryInputHash"',
		categoryUpdatedAt: new Date(),
	};
}

/** The arguments are SQL expressions: the category and the rule's provider and version parameters. */
export function ruleCategorySql({
	category,
	provider,
	ruleVersion,
}: {
	category: string;
	provider: string;
	ruleVersion: string;
}): string {
	return `"category" = ${category}, "categoryStatus" = 'COMPLETED', "categorySource" = NULL,
		"categoryConfidence" = '1', "categoryProvider" = ${provider}, "categoryModel" = NULL,
		"categoryPromptVersion" = ${ruleVersion}, "categorySearchTrace" = NULL, "categorySuggestions" = NULL, "categoryLastError" = NULL,
		"categoryAppliedInputHash" = "categoryInputHash", "categoryWaitingUntil" = NULL, "categoryRerunAt" = NULL,
		"categoryUpdatedAt" = now()`;
}

/** Sends a row whose input changed in a sync back to the model; it keeps its category until the new one lands. */
export function syncRecheckValues(): CategoryFieldsUpdate {
	return {categoryStatus: 'PENDING', categoryLastError: null};
}

/** Sends a row filled from history back to the model; it keeps its category until the new one lands. */
export function historyRecheckValues(): CategoryFieldsUpdate {
	return {categoryStatus: 'PENDING', categoryUpdatedAt: new Date()};
}

export function modelClaimValues(claimedAt: Date): CategoryFieldsUpdate {
	return {categoryStatus: 'PROCESSING', categoryWaitingUntil: null, categoryUpdatedAt: claimedAt};
}

export function modelClaimRenewalValues(): CategoryFieldsUpdate {
	return {categoryUpdatedAt: new Date()};
}

export function modelCompletionValues(
	values: Pick<
		CategoryFieldsUpdate,
		| 'category'
		| 'categoryConfidence'
		| 'categoryProvider'
		| 'categoryModel'
		| 'categoryPromptVersion'
		| 'categorySearchTrace'
		| 'categorySuggestions'
	>,
	source: BankTransactionCategorizationSource | null,
	inputHash: string,
): CategoryFieldsUpdate {
	return {
		...values,
		categoryStatus: 'COMPLETED',
		categorySource: source,
		categoryAppliedInputHash: inputHash,
		categoryLastError: null,
		categoryWaitingUntil: null,
		categoryRerunAt: null,
		categoryUpdatedAt: new Date(),
	};
}

/**
 * Rows whose owner turned AI categorization off; with `forAccount`, only that account's rows (binds `:accountId`).
 * Bare column names, so it reads the row of an update or of a single-table select.
 */
export function aiCategorizationOffSql({forAccount = false}: {forAccount?: boolean} = {}): string {
	return `"bankAccountId" IN (SELECT a."id" FROM "bank_accounts" a
		JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
		JOIN "accounts" o ON o."id" = c."accountId"
		WHERE o."aiCategorizationEnabled" = false${forAccount ? ' AND o."id" = :accountId' : ''})`;
}

/** A row not sent because its owner turned AI categorization off keeps its category. */
export function skippedValues(): CategoryFieldsUpdate {
	return {
		categoryStatus: 'SKIPPED',
		categoryLastError: null,
		categoryWaitingUntil: null,
		categoryUpdatedAt: new Date(),
	};
}

/** A failed model call: the row keeps its category and records a safe message. */
export function modelFailureValues(
	categoryStatus: Extract<BankTransactionCategorizationStatus, 'PENDING' | 'FAILED'>,
	categoryLastError: string,
): CategoryFieldsUpdate {
	return {categoryStatus, categoryLastError, categoryWaitingUntil: null, categoryUpdatedAt: new Date()};
}
