import type {
	BankTransactionCategorizationSource,
	BankTransactionCategorizationStatus,
	BankTransactionCategory,
} from '@wisp/contracts';

import type {BankTransaction} from '../bank-transaction.entity';
import type {BankTransactionCategorizationSearchTrace} from './bank-transaction-categorization.types';
import {CLAIMABLE_CATEGORIZATION_STATUSES, isManualCategorySource} from './bank-transaction-categorization.types';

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

export function isCounterpartyPayment(row: CategoryEligibilityRow): boolean {
	return row.ownTransferEvidence == null && row.financialEventType == null;
}

export function counterpartyPaymentSql(alias?: string): string {
	return `(${column(alias, 'ownTransferEvidence')} IS NULL AND ${column(alias, 'financialEventType')} IS NULL)`;
}

export function isModelCategorizable(row: CategoryEligibilityRow): boolean {
	return !isManualCategorySource(row.categorySource) && isCounterpartyPayment(row);
}

export function modelCategorizableSql(alias?: string): string {
	return `(${column(alias, 'categorySource')} IS DISTINCT FROM 'MANUAL' AND ${counterpartyPaymentSql(alias)})`;
}

const PROCESSING_CLAIM_OUTLASTS_ONE_ROW_GROUP_MS = 15 * 60 * 1000;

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
			staleBefore: new Date(Date.now() - PROCESSING_CLAIM_OUTLASTS_ONE_ROW_GROUP_MS),
		},
	};
}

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

export type StoredCategoryFields = Pick<BankTransaction, (typeof STORED_CATEGORY_FIELDS)[number]>;

export function storedCategoryFields(row: BankTransaction): StoredCategoryFields {
	return Object.fromEntries(STORED_CATEGORY_FIELDS.map((field) => [field, row[field]])) as StoredCategoryFields;
}

export function restoredCategorySql({
	current,
	earlier,
	inputChanged,
}: {
	current: string;
	earlier: string;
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

export function syncRecheckValues(): CategoryFieldsUpdate {
	return {categoryStatus: 'PENDING', categoryLastError: null};
}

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

export function aiCategorizationOffSql({forAccount = false}: {forAccount?: boolean} = {}): string {
	return `"bankAccountId" IN (SELECT a."id" FROM "bank_accounts" a
		JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
		JOIN "accounts" o ON o."id" = c."accountId"
		WHERE o."aiCategorizationEnabled" = false${forAccount ? ' AND o."id" = :accountId' : ''})`;
}

export function skippedValues(): CategoryFieldsUpdate {
	return {
		categoryStatus: 'SKIPPED',
		categoryLastError: null,
		categoryWaitingUntil: null,
		categoryUpdatedAt: new Date(),
	};
}

export function modelFailureValues(
	categoryStatus: Extract<BankTransactionCategorizationStatus, 'PENDING' | 'FAILED'>,
	categoryLastError: string,
): CategoryFieldsUpdate {
	return {categoryStatus, categoryLastError, categoryWaitingUntil: null, categoryUpdatedAt: new Date()};
}
