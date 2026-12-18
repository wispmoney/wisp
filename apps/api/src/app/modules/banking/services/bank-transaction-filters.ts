import {
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCashFlowFilterValue,
	type BankTransactionCategorizationStatus,
	type BankTransactionCategory,
	type BankTransactionCategoryStatusFilterValue,
	type CashFlowInterval,
} from '@wisp/contracts';
import {Brackets, type ObjectLiteral, type Repository, SelectQueryBuilder} from 'typeorm';

import type {BankTransactionFilterQueryDto} from '../api/dtos/bank-transaction-query.dto';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '../bank-transaction-financial-event';
import type {BankTransaction} from '../bank-transaction.entity';
import {MERCHANT_STATUSES} from '../merchant-logos/merchant.entity';
import {ONE_OFF_JUMP} from '../recurring/recurring-series-detection';
import type {Calendar} from '../summary/calendar';
import type {Report} from '../summary/report-scope';

const REFUND = 'REFUND' satisfies BankTransactionCategory;
const FAILED = 'FAILED' satisfies BankTransactionCategorizationStatus;
const PENDING = 'PENDING' satisfies BankTransactionCategorizationStatus;
const PROCESSING = 'PROCESSING' satisfies BankTransactionCategorizationStatus;
const SKIPPED = 'SKIPPED' satisfies BankTransactionCategorizationStatus;

export const SQL_BASE_AMOUNT = '"transaction"."amountInBaseCurrency"';
const SQL_DAY = '"transaction"."date"::timestamp';
const sqlMonthStart = (month: string) =>
	`(${month} + (LEAST(:monthStartDay, EXTRACT(DAY FROM ${month} + interval '1 month' - interval '1 day')::int) - 1) * interval '1 day')`;
const SQL_CALENDAR_MONTH = `date_trunc('month', ${SQL_DAY})`;
const SQL_MONTH_NAME = `(CASE WHEN ${SQL_DAY} >= ${sqlMonthStart(SQL_CALENDAR_MONTH)} THEN ${SQL_CALENDAR_MONTH} ELSE ${SQL_CALENDAR_MONTH} - interval '1 month' END)`;
const SQL_PERIOD_START = `to_char(CASE WHEN :interval = 'week' THEN date_trunc('week', ${SQL_DAY}) ELSE ${sqlMonthStart(`date_trunc(:interval, ${SQL_MONTH_NAME})`)} END, 'YYYY-MM-DD')`;

export function selectPeriodStart<T extends ObjectLiteral>(
	query: SelectQueryBuilder<T>,
	interval: CashFlowInterval,
	{monthStartDay}: Calendar,
): SelectQueryBuilder<T> {
	return query.select(SQL_PERIOD_START, 'start').setParameters({interval, monthStartDay});
}

// apps/api/docs/banking-invariants.md, "Provider field normalization": currency and direction codes are stored normalized.
const INDICATOR_SQL = '"transaction"."creditDebitIndicator"';
// PostgreSQL: `NOT (NULL OR FALSE)` is NULL, and a NULL condition drops the row.
export const SQL_INTERNAL = `("transaction"."financialEventType" IS NOT DISTINCT FROM '${BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE}' OR "transaction"."ownTransferEvidence" IS NOT NULL)`;
// apps/api/docs/banking-invariants.md, "Totals and financial events": rows left out stay in the list and in balances, and no total counts them.
export const SQL_LEFT_OUT = `("transaction"."leftOutOfTotals")`;
export const SQL_HIDDEN_ACCOUNT = `("bankAccount"."isHidden")`;
// apps/api/docs/banking-invariants.md, "Totals and financial events": the one rule for whether a row counts in any total; balances never read it.
export const SQL_COUNTED_IN_TOTALS = `(NOT ${SQL_INTERNAL} AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
// apps/api/docs/banking-invariants.md, "Totals and financial events": spending is every counted debit plus `REFUND` credits.
export const SQL_SPENDING = `(${SQL_COUNTED_IN_TOTALS} AND (${INDICATOR_SQL} = 'DBIT' OR (${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" = '${REFUND}')))`;
export const SQL_INCOME = `(${SQL_COUNTED_IN_TOTALS} AND ${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" IS DISTINCT FROM '${REFUND}')`;
export const SQL_OWN_TRANSFER_DEBIT = `("transaction"."ownTransferEvidence" IS NOT NULL AND ${INDICATOR_SQL} = 'DBIT' AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
export const SQL_MISSING_BASE_AMOUNT = `(${SQL_COUNTED_IN_TOTALS} AND ${SQL_BASE_AMOUNT} IS NULL)`;

// apps/api/docs/banking-invariants.md, "Totals and financial events": a pending payment near a bill's next due day and last amount counts as that bill's.
export const SQL_RECURRING_BILL = `("transaction"."id" = ANY(:billPaymentIds::uuid[]) OR (UPPER(BTRIM(COALESCE("transaction"."transactionStatus", ''))) = 'PDNG' AND EXISTS (SELECT 1 FROM unnest(:latestBillPaymentIds::uuid[], :billsDueFrom::date[]) bill("paymentId", "dueFrom") JOIN "bank_transactions" latest ON latest."id" = bill."paymentId" WHERE "transaction"."date" >= bill."dueFrom" AND latest."merchantKey" = "transaction"."merchantKey" AND latest."currency" = "transaction"."currency" AND ABS(latest."amount" - "transaction"."amount") <= ABS(latest."amount") * ${ONE_OFF_JUMP.percent} / 100)))`;
export const recurringBillParameters = (bills: {
	transactionIds: readonly string[];
	due: ReadonlyArray<{latestTransactionId: string; from: string}>;
}) => ({
	billPaymentIds: bills.transactionIds,
	latestBillPaymentIds: bills.due.map(({latestTransactionId}) => latestTransactionId),
	billsDueFrom: bills.due.map(({from}) => from),
});

export const SQL_MERCHANT_KEY_NAME = `substring("transaction"."merchantKey" from position(':' in "transaction"."merchantKey") + 1)`;
export function sqlMerchantGroupName(alias: string): string {
	return `COALESCE(NULLIF(btrim(${alias}."company"), ''), btrim(${alias}."brand"))`;
}

// apps/api/docs/banking-invariants.md, "Totals and financial events": a branded merchant groups by its company's name; internal rows belong to no group.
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
// apps/api/docs/banking-invariants.md, "Totals and financial events": `UNCATEGORIZED` takes `NEEDS_REVIEW` and rows with no category that are no financial event.
export const SQL_NO_USABLE_CATEGORY = `("transaction"."category" = 'NEEDS_REVIEW' OR ("transaction"."category" IS NULL AND "transaction"."financialEventType" IS NULL))`;
// apps/api/docs/banking-invariants.md, "Totals and financial events": a breakdown part's category key lists that part's rows in the category filter.
export const SQL_CATEGORY_KEY = `COALESCE(NULLIF("transaction"."category", 'NEEDS_REVIEW'), '${BANK_TRANSACTION_UNCATEGORIZED}')`;
export const SQL_CATEGORIZING = `("transaction"."categoryStatus" IN ('${PENDING}', '${PROCESSING}') AND "transaction"."category" IS NULL AND "transaction"."financialEventType" IS NULL)`;

// apps/api/docs/ai-limits.md, "AI allowance": only rows with no category count as waiting.
export const SQL_WAITING = `("transaction"."categoryWaitingUntil" IS NOT NULL AND "transaction"."category" IS NULL)`;

const CATEGORY_STATUS_SQL: Record<BankTransactionCategoryStatusFilterValue, string> = {
	FAILED: SQL_CATEGORIZATION_FAILED,
	CATEGORIZING: SQL_CATEGORIZING,
};

const anyOf = (conditions: string[]) => `(${conditions.join(' OR ')})`;

export const SQL_INCOME_SOURCE = `COALESCE(NULLIF("transaction"."merchantKey", ''), "transaction"."displayDescription")`;
const SQL_CATEGORIZATION_SKIPPED = `("transaction"."categoryStatus" = '${SKIPPED}' AND "transaction"."category" IS NULL)`;
// apps/api/docs/banking-invariants.md, "Totals and financial events": `uncategorized` lists the rows waiting for the owner to pick a category, each once.
export const SQL_UNCATEGORIZED = `("transaction"."category" = 'NEEDS_REVIEW' OR ${SQL_CATEGORIZATION_FAILED} OR ${SQL_CATEGORIZATION_SKIPPED})`;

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

export function limitToReportAccounts(
	query: SelectQueryBuilder<BankTransaction>,
	bankAccountIds: Report['bankAccountIds'],
): void {
	if (bankAccountIds)
		query.andWhere('"bankAccount"."id" = ANY(:reportAccountIds::uuid[])', {reportAccountIds: bankAccountIds});
}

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

// apps/api/docs/banking-invariants.md, "Totals and financial events": every total reconciles with the list under the same filter.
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
					// apps/api/docs/banking-invariants.md, "Totals and financial events": spending rows never carry a financial event, since every event is internal.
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
		// apps/api/docs/banking-invariants.md, "Totals and financial events": `MISSING` lists exactly the rows totals leave out for want of a base-currency amount.
		query.andWhere(
			filter.baseAmount === 'PRESENT'
				? `"transaction"."amountInBaseCurrency" IS NOT NULL`
				: SQL_MISSING_BASE_AMOUNT,
		);
	}
	// apps/api/docs/banking-invariants.md, "Totals and financial events": a row not yet converted matches neither amount bound.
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
				// PostgreSQL: LIKE reads `%`, `_` and `\` as wildcards and escape.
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
