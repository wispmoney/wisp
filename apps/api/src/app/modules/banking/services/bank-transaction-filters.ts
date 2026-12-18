import {
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCashFlowFilterValue,
	type BankTransactionCategorizationStatus,
	type BankTransactionCategory,
	type BankTransactionCategoryStatusFilterValue,
} from '@wisp/contracts';
import {Brackets, type Repository, SelectQueryBuilder} from 'typeorm';

import type {BankTransactionFilterQueryDto} from '../api/dtos/bank-transaction-query.dto';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '../bank-transaction-financial-event';
import type {BankTransaction} from '../bank-transaction.entity';
import {MERCHANT_STATUSES} from '../merchant-logos/merchant.entity';
import {SPIKE} from '../recurring/recurring-series-detection';
import type {Report} from '../summary/report-scope';

const REFUND = 'REFUND' satisfies BankTransactionCategory;
const FAILED = 'FAILED' satisfies BankTransactionCategorizationStatus;
const PENDING = 'PENDING' satisfies BankTransactionCategorizationStatus;
const PROCESSING = 'PROCESSING' satisfies BankTransactionCategorizationStatus;
const SKIPPED = 'SKIPPED' satisfies BankTransactionCategorizationStatus;

/** The row's amount in the owner's base currency; null until it is converted. */
export const SQL_BASE_AMOUNT = '"transaction"."amountInBaseCurrency"';
const SQL_DAY = '"transaction"."date"::timestamp';
/** The first day of the month (a timestamp) named `month` (a timestamp on its 1st), under `:monthStartDay`. */
const sqlMonthStart = (month: string) =>
	`(${month} + (LEAST(:monthStartDay, EXTRACT(DAY FROM ${month} + interval '1 month' - interval '1 day')::int) - 1) * interval '1 day')`;
const SQL_CALENDAR_MONTH = `date_trunc('month', ${SQL_DAY})`;
/** The 1st of the calendar month the row's month starts in. */
const SQL_MONTH_NAME = `(CASE WHEN ${SQL_DAY} >= ${sqlMonthStart(SQL_CALENDAR_MONTH)} THEN ${SQL_CALENDAR_MONTH} ELSE ${SQL_CALENDAR_MONTH} - interval '1 month' END)`;
/**
 * The first day of the row's week, month, quarter or year (`YYYY-MM-DD`, as `periodStarts` gives it); binds `:interval`
 * and `:monthStartDay`, the month start day of the calendar it counts (`summary/calendar`).
 */
export const SQL_PERIOD_START = `to_char(CASE WHEN :interval = 'week' THEN date_trunc('week', ${SQL_DAY}) ELSE ${sqlMonthStart(`date_trunc(:interval, ${SQL_MONTH_NAME})`)} END, 'YYYY-MM-DD')`;

// Provider writes persist canonical currency and direction codes.
const INDICATOR_SQL = '"transaction"."creditDebitIndicator"';
// Null-safe on purpose: these predicates are negated, and `NOT (NULL OR FALSE)` would drop ordinary rows.
export const SQL_INTERNAL = `("transaction"."financialEventType" IS NOT DISTINCT FROM '${BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE}' OR "transaction"."ownTransferEvidence" IS NOT NULL)`;
/** Rows the owner left out of totals: they stay in the list and in balances, and no total counts them. */
export const SQL_LEFT_OUT = `("transaction"."leftOutOfTotals")`;
/** Rows of an account the owner hid; needs the owner-scoped `bankAccount` alias (`createOwnerScopedQuery`). */
export const SQL_HIDDEN_ACCOUNT = `("bankAccount"."isHidden")`;
/**
 * The one rule for whether a row counts in spending and income, and so in every total built on them (cash flow, the
 * breakdown, the list's totals, the month summary, merchants, recurring detection): it is no internal movement, the
 * owner has not left it out, and its account is not hidden. Balances never read it, because the money did move.
 */
export const SQL_COUNTED_IN_TOTALS = `(NOT ${SQL_INTERNAL} AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
/** Debits, including payments to other people, plus refund credits, which reduce spending. */
export const SQL_SPENDING = `(${SQL_COUNTED_IN_TOTALS} AND (${INDICATOR_SQL} = 'DBIT' OR (${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" = '${REFUND}')))`;
export const SQL_INCOME = `(${SQL_COUNTED_IN_TOTALS} AND ${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" IS DISTINCT FROM '${REFUND}')`;
/** The own transfers the summary totals as moved between accounts; one left out of totals or on a hidden account is not among them. */
export const SQL_OWN_TRANSFER_DEBIT = `("transaction"."ownTransferEvidence" IS NOT NULL AND ${INDICATOR_SQL} = 'DBIT' AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
/** Rows a total would count but cannot yet, for want of a base-currency amount. */
export const SQL_MISSING_BASE_AMOUNT = `(${SQL_COUNTED_IN_TOTALS} AND ${SQL_BASE_AMOUNT} IS NULL)`;

/**
 * A payment of one of the owner's recurring bills; binds `recurringBillParameters`. Detection reads booked rows only, so
 * a pending payment to the payee of a bill counts as that bill's when the bill's next payment is nearer than its last,
 * and its amount is near the last by detection's own share without its fixed amount: a small bill doubling is as unusual
 * as a big one.
 */
export const SQL_RECURRING_BILL = `("transaction"."id" = ANY(:billPaymentIds::uuid[]) OR (UPPER(BTRIM(COALESCE("transaction"."transactionStatus", ''))) = 'PDNG' AND EXISTS (SELECT 1 FROM unnest(:latestBillPaymentIds::uuid[], :billsDueFrom::date[]) bill("paymentId", "dueFrom") JOIN "bank_transactions" latest ON latest."id" = bill."paymentId" WHERE "transaction"."date" >= bill."dueFrom" AND latest."merchantKey" = "transaction"."merchantKey" AND latest."currency" = "transaction"."currency" AND ABS(latest."amount" - "transaction"."amount") <= ABS(latest."amount") * ${SPIKE.percent} / 100)))`;
export const recurringBillParameters = (bills: {
	transactionIds: readonly string[];
	due: ReadonlyArray<{latestTransactionId: string; from: string}>;
}) => ({
	billPaymentIds: bills.transactionIds,
	latestBillPaymentIds: bills.due.map(({latestTransactionId}) => latestTransactionId),
	billsDueFrom: bills.due.map(({from}) => from),
});

/** The SQL form of getMerchantKeyName: the stored merchant key without its direction. */
export const SQL_MERCHANT_KEY_NAME = `substring("transaction"."merchantKey" from position(':' in "transaction"."merchantKey") + 1)`;
export function sqlMerchantGroupName(alias: string): string {
	return `COALESCE(NULLIF(btrim(${alias}."company"), ''), btrim(${alias}."brand"))`;
}

/**
 * The row's merchant group (`MERCHANT_GROUP_ID_PATTERN`): the owner's merchant identified with a brand groups by the
 * lowercased name of its company, any other merchant key is its own group. Own transfers, currency exchanges and rows
 * without a merchant key have none. Needs the owner-scoped `connection` alias.
 */
export const SQL_MERCHANT_GROUP = `(CASE WHEN "transaction"."merchantKey" IS NULL OR ${SQL_INTERNAL} OR ${SQL_MERCHANT_KEY_NAME} = '' THEN NULL ELSE COALESCE((SELECT 'b_' || md5(lower(${sqlMerchantGroupName('merchant')})) FROM "merchants" merchant WHERE merchant."accountId" = "connection"."accountId" AND merchant."key" = ${SQL_MERCHANT_KEY_NAME} AND merchant."status" = '${MERCHANT_STATUSES.IDENTIFIED}' AND btrim(merchant."brand") <> ''), 'k_' || md5(${SQL_MERCHANT_KEY_NAME})) END)`;

const CASH_FLOW_SQL: Record<BankTransactionCashFlowFilterValue, string> = {
	SPENDING: SQL_SPENDING,
	INCOME: SQL_INCOME,
	INTERNAL: SQL_INTERNAL,
	CURRENCY_EXCHANGE: `("transaction"."financialEventType" = '${BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE}')`,
	OWN_TRANSFER: '("transaction"."ownTransferEvidence" IS NOT NULL)',
	LEFT_OUT: SQL_LEFT_OUT,
};

export const SQL_CATEGORIZATION_FAILED = `("transaction"."categoryStatus" = '${FAILED}' AND "transaction"."category" IS NULL)`;
/**
 * A row the list's category filter lists under `UNCATEGORIZED`: one the AI could not place, or one with no category
 * that is not a financial event, which takes none.
 */
export const SQL_NO_USABLE_CATEGORY = `("transaction"."category" = 'NEEDS_REVIEW' OR ("transaction"."category" IS NULL AND "transaction"."financialEventType" IS NULL))`;
/** The key breakdowns group a row's category by, so each part's key lists that part's rows in the category filter. */
export const SQL_CATEGORY_KEY = `COALESCE(NULLIF("transaction"."category", 'NEEDS_REVIEW'), '${BANK_TRANSACTION_UNCATEGORIZED}')`;
export const SQL_CATEGORIZING = `("transaction"."categoryStatus" IN ('${PENDING}', '${PROCESSING}') AND "transaction"."category" IS NULL AND "transaction"."financialEventType" IS NULL)`;

/**
 * Waiting: no category yet and past the owner's AI allowance. A categorized row whose re-check waits keeps its category
 * and is not waiting.
 */
export const SQL_WAITING = `("transaction"."categoryWaitingUntil" IS NOT NULL AND "transaction"."category" IS NULL)`;

const CATEGORY_STATUS_SQL: Record<BankTransactionCategoryStatusFilterValue, string> = {
	FAILED: SQL_CATEGORIZATION_FAILED,
	CATEGORIZING: SQL_CATEGORIZING,
};

const anyOf = (conditions: string[]) => `(${conditions.join(' OR ')})`;

export const SQL_INCOME_SOURCE = `COALESCE(NULLIF("transaction"."merchantKey", ''), "transaction"."displayDescription")`;
const SQL_CATEGORIZATION_SKIPPED = `("transaction"."categoryStatus" = '${SKIPPED}' AND "transaction"."category" IS NULL)`;
/** Uncategorized: the rows that wait for the owner to pick a category, each once. */
export const SQL_UNCATEGORIZED = `("transaction"."category" = 'NEEDS_REVIEW' OR ${SQL_CATEGORIZATION_FAILED} OR ${SQL_CATEGORIZATION_SKIPPED})`;

/** Owner-scoped ledger query; transaction and bankAccount aliases are shared with the filters below. */
export function createOwnerScopedQuery(
	repository: Repository<BankTransaction>,
	accountId: string,
	bankAccountIds?: Report['bankAccountIds'],
) {
	const query = repository
		.createQueryBuilder('transaction')
		.innerJoin('transaction.bankAccount', 'bankAccount')
		.innerJoin('bankAccount.bankConnection', 'connection')
		.where('connection.accountId = :accountId', {accountId});
	limitToReportAccounts(query, bankAccountIds);
	return query;
}

/** Undefined limits nothing; an empty list matches no row. */
export function limitToReportAccounts(
	query: SelectQueryBuilder<BankTransaction>,
	bankAccountIds: Report['bankAccountIds'],
): void {
	if (bankAccountIds)
		query.andWhere('"bankAccount"."id" = ANY(:reportAccountIds::uuid[])', {reportAccountIds: bankAccountIds});
}

/** The owner's first transaction `date` over every row, internal ones included: where their history starts. */
export async function findFirstTransactionDate(
	repository: Repository<BankTransaction>,
	accountId: string,
	bankAccountIds?: Report['bankAccountIds'],
): Promise<string | null> {
	const row = await createOwnerScopedQuery(repository, accountId, bankAccountIds)
		.select(`to_char(MIN("transaction"."date"), 'YYYY-MM-DD')`, 'first')
		.getRawOne<{first: string | null}>();
	return row?.first ?? null;
}

export function filterDates(filter: BankTransactionFilterQueryDto | undefined) {
	return filter?.date ?? filter?.bookingDate;
}

/** Shared so every summary number reconciles with a filtered list. */
export function applyBankTransactionFilters(
	query: SelectQueryBuilder<BankTransaction>,
	filter: BankTransactionFilterQueryDto | undefined,
	recurringTransactionIds?: readonly string[],
): void {
	if (recurringTransactionIds) query.andWhereInIds(recurringTransactionIds);
	const date = filterDates(filter);
	if (date?.from) query.andWhere('transaction.date >= :dateFrom', {dateFrom: date.from});
	if (date?.to) query.andWhere('transaction.date <= :dateTo', {dateTo: date.to});
	if (filter?.bankAccountIds && filter.bankAccountIds.length > 0) {
		query.andWhere('bankAccount.id IN (:...bankAccountIds)', {
			bankAccountIds: filter.bankAccountIds,
		});
	}
	const categoryFilters = filter?.categories;
	if (categoryFilters && categoryFilters.length > 0) {
		const categorizedCategories = categoryFilters.filter((category) => category !== BANK_TRANSACTION_UNCATEGORIZED);
		const includesUncategorized = categoryFilters.includes(BANK_TRANSACTION_UNCATEGORIZED);

		query.andWhere(
			new Brackets((categoryQuery) => {
				if (categorizedCategories.length > 0) {
					categoryQuery.where('transaction.category IN (:...categories)', {
						categories: categorizedCategories,
					});
				}
				if (includesUncategorized) {
					// The summary keys spending rows without a usable category as UNCATEGORIZED. They match this
					// condition because every financial event type is internal, so spending rows never carry one.
					if (categorizedCategories.length > 0) categoryQuery.orWhere(SQL_NO_USABLE_CATEGORY);
					else categoryQuery.where(SQL_NO_USABLE_CATEGORY);
				}
			}),
		);
	}
	if (filter?.categorySources && filter.categorySources.length > 0) {
		query.andWhere('transaction.categorySource IN (:...categorySources)', {
			categorySources: filter.categorySources,
		});
	}

	const eventFilters = filter?.financialEventTypes ?? [];
	const financialEventTypes = eventFilters.filter((value) => value !== BANK_TRANSACTION_OWN_TRANSFER_FILTER);
	const activityConditions = [
		...(financialEventTypes.length > 0 ? ['transaction.financialEventType IN (:...financialEventTypes)'] : []),
		...(eventFilters.includes(BANK_TRANSACTION_OWN_TRANSFER_FILTER)
			? ['transaction.ownTransferEvidence IS NOT NULL']
			: []),
	];
	if (activityConditions.length > 0) {
		query.andWhere(anyOf(activityConditions), {financialEventTypes});
	}

	if (filter?.cashFlows && filter.cashFlows.length > 0) {
		query.andWhere(anyOf(filter.cashFlows.map((cashFlow) => CASH_FLOW_SQL[cashFlow])));
	}
	if (filter?.baseAmount) {
		// MISSING lists exactly the rows totals leave out (`excluded.missingBaseAmount`); rows no total counts (own
		// transfers, currency exchanges, rows left out) are not missing from them.
		query.andWhere(
			filter.baseAmount === 'PRESENT'
				? `"transaction"."amountInBaseCurrency" IS NOT NULL`
				: SQL_MISSING_BASE_AMOUNT,
		);
	}
	// A row not yet converted has no size to compare, so neither bound matches it.
	if (filter?.amount?.min !== undefined) {
		query.andWhere(`ABS(${SQL_BASE_AMOUNT}) >= :amountMin::numeric`, {amountMin: filter.amount.min});
	}
	if (filter?.amount?.max !== undefined) {
		query.andWhere(`ABS(${SQL_BASE_AMOUNT}) <= :amountMax::numeric`, {amountMax: filter.amount.max});
	}
	if (filter?.categoryStatuses && filter.categoryStatuses.length > 0) {
		query.andWhere(anyOf(filter.categoryStatuses.map((status) => CATEGORY_STATUS_SQL[status])));
	}
	if (filter?.merchantGroup) {
		query.andWhere(`${SQL_MERCHANT_GROUP} = :merchantGroup`, {merchantGroup: filter.merchantGroup});
	}
	if (filter?.incomeSource) {
		query.andWhere(`${SQL_INCOME_SOURCE} = :incomeSource`, {incomeSource: filter.incomeSource});
	}
	if (filter?.uncategorized || filter?.needsAttention) {
		query.andWhere(SQL_UNCATEGORIZED);
	}
	if (filter?.waiting) {
		query.andWhere(SQL_WAITING);
	}
	if (filter?.tagIds && filter.tagIds.length > 0) {
		query.andWhere(
			`EXISTS (SELECT 1 FROM "bank_transaction_tags" tagged
				WHERE tagged."transactionId" = "transaction"."id" AND tagged."tagId" IN (:...tagIds))`,
			{tagIds: filter.tagIds},
		);
	}

	const search = filter?.search?.trim();
	if (search) {
		query.andWhere(
			new Brackets((searchQuery) => {
				// The search is literal text: escape LIKE's wildcards and its escape character.
				const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
				searchQuery
					.where(`transaction.description ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.counterpartyName ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.remittanceInformation ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.note ILIKE :search ESCAPE '\\'`, {search: pattern});
			}),
		);
	}
}
