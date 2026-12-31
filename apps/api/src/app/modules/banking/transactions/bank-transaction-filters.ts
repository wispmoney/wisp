import {
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCashFlowFilterValue,
	type BankTransactionCategorizationStatus,
	type BankTransactionCategory,
	type BankTransactionCategoryFilterValue,
	type BankTransactionCategoryStatusFilterValue,
	type BankTransactionFilter,
	type CashFlowInterval,
	type SearchedDay,
	searchedAmount,
	searchedDay,
} from '@wisp/contracts';
import {Brackets, type ObjectLiteral, type Repository, SelectQueryBuilder} from 'typeorm';

import {addDays} from '@core/time/days';

import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '../bank-transaction-financial-event';
import {sqlFinancialEvent, sqlHiddenAccount, sqlInternalMovement, sqlPending} from '../bank-transaction-row-rules';
import type {BankTransaction} from '../bank-transaction.entity';
import {MERCHANT_STATUSES} from '../merchant-logos/merchant.entity';
import {ONE_OFF_JUMP} from '../recurring/recurring-series-detection';
import type {RecurringSeriesService} from '../recurring/recurring-series.service';
import type {Calendar} from '../reports/calendar';
import type {Report} from '../reports/report-scope';

const REFUND = 'REFUND' satisfies BankTransactionCategory;
const FAILED = 'FAILED' satisfies BankTransactionCategorizationStatus;
const PENDING = 'PENDING' satisfies BankTransactionCategorizationStatus;
const PROCESSING = 'PROCESSING' satisfies BankTransactionCategorizationStatus;
const SKIPPED = 'SKIPPED' satisfies BankTransactionCategorizationStatus;

export const SQL_BASE_AMOUNT = '"transaction"."amountInBaseCurrency"';
export const SQL_BASE_AMOUNT_CENTS = `ROUND(${SQL_BASE_AMOUNT} * 100)`;
export const SQL_HAS_BASE_AMOUNT = `${SQL_BASE_AMOUNT} IS NOT NULL`;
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

const INDICATOR_SQL = '"transaction"."creditDebitIndicator"';
export const SQL_INTERNAL = sqlInternalMovement('"transaction"');
const SQL_LEFT_OUT = `("transaction"."leftOutOfTotals")`;
export const SQL_HIDDEN_ACCOUNT = sqlHiddenAccount('"bankAccount"');
export const SQL_COUNTED_IN_TOTALS = `(NOT ${SQL_INTERNAL} AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
export const SQL_SPENDING = `(${SQL_COUNTED_IN_TOTALS} AND (${INDICATOR_SQL} = 'DBIT' OR (${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" = '${REFUND}')))`;
export const SQL_INCOME = `(${SQL_COUNTED_IN_TOTALS} AND ${INDICATOR_SQL} = 'CRDT' AND "transaction"."category" IS DISTINCT FROM '${REFUND}')`;
export const SQL_OWN_TRANSFER_DEBIT = `("transaction"."ownTransferEvidence" IS NOT NULL AND ${INDICATOR_SQL} = 'DBIT' AND NOT ${SQL_LEFT_OUT} AND NOT ${SQL_HIDDEN_ACCOUNT})`;
export const SQL_MISSING_BASE_AMOUNT = `(${SQL_COUNTED_IN_TOTALS} AND ${SQL_BASE_AMOUNT} IS NULL)`;

export const SQL_RECURRING_BILL = `("transaction"."id" = ANY(:billPaymentIds::uuid[]) OR (${sqlPending('"transaction"')} AND EXISTS (SELECT 1 FROM unnest(:latestBillPaymentIds::uuid[], :billsDueFrom::date[]) bill("paymentId", "dueFrom") JOIN "bank_transactions" latest ON latest."id" = bill."paymentId" WHERE "transaction"."date" >= bill."dueFrom" AND latest."merchantKey" = "transaction"."merchantKey" AND latest."currency" = "transaction"."currency" AND ABS(latest."amount" - "transaction"."amount") <= ABS(latest."amount") * ${ONE_OFF_JUMP.percent} / 100)))`;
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

export function sqlBrandGroupId(alias: string): string {
	return `'b_' || md5(lower(${sqlMerchantGroupName(alias)}))`;
}
export function sqlMerchantGroupId(key: string, accountId: string): string {
	return `COALESCE((SELECT ${sqlBrandGroupId('merchant')} FROM "merchants" merchant WHERE merchant."accountId" = ${accountId} AND merchant."key" = ${key} AND merchant."status" = '${MERCHANT_STATUSES.IDENTIFIED}' AND btrim(merchant."brand") <> ''), 'k_' || md5(${key}))`;
}

export const SQL_MERCHANT_GROUP = `(CASE WHEN "transaction"."merchantKey" IS NULL OR ${SQL_INTERNAL} OR ${SQL_MERCHANT_KEY_NAME} = '' THEN NULL ELSE ${sqlMerchantGroupId(SQL_MERCHANT_KEY_NAME, '"connection"."accountId"')} END)`;

const CASH_FLOW_SQL: Record<BankTransactionCashFlowFilterValue, string> = {
	SPENDING: SQL_SPENDING,
	INCOME: SQL_INCOME,
	INTERNAL: SQL_INTERNAL,
	CURRENCY_EXCHANGE: `("transaction"."financialEventType" = '${BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE}')`,
	OWN_TRANSFER: '("transaction"."ownTransferEvidence" IS NOT NULL)',
	LEFT_OUT: SQL_LEFT_OUT,
};

export const SQL_CATEGORIZATION_FAILED = `("transaction"."categoryStatus" = '${FAILED}' AND "transaction"."category" IS NULL)`;
const SQL_NO_CATEGORY_AND_NO_EVENT = `("transaction"."category" IS NULL AND NOT ${sqlFinancialEvent('"transaction"')})`;
export const SQL_NO_USABLE_CATEGORY = `("transaction"."category" = 'NEEDS_REVIEW' OR ${SQL_NO_CATEGORY_AND_NO_EVENT})`;
export const SQL_CATEGORY_KEY = `COALESCE(NULLIF("transaction"."category", 'NEEDS_REVIEW'), '${BANK_TRANSACTION_UNCATEGORIZED}')`;
export const SQL_CATEGORIZING = `("transaction"."categoryStatus" IN ('${PENDING}', '${PROCESSING}') AND ${SQL_NO_CATEGORY_AND_NO_EVENT})`;

export const SQL_WAITING = `("transaction"."categoryWaitingUntil" IS NOT NULL AND "transaction"."category" IS NULL)`;

const CATEGORY_STATUS_SQL: Record<BankTransactionCategoryStatusFilterValue, string> = {
	FAILED: SQL_CATEGORIZATION_FAILED,
	CATEGORIZING: SQL_CATEGORIZING,
};

const anyOf = (conditions: string[]) => `(${conditions.join(' OR ')})`;

export const SQL_INCOME_SOURCE = `COALESCE(NULLIF("transaction"."merchantKey", ''), "transaction"."displayDescription")`;
const SQL_CATEGORIZATION_SKIPPED = `("transaction"."categoryStatus" = '${SKIPPED}' AND "transaction"."category" IS NULL)`;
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

export async function findCategoriesSpentBefore(
	repository: Repository<BankTransaction>,
	accountId: string,
	start: string,
	bankAccountIds?: Report['bankAccountIds'],
): Promise<ReadonlySet<BankTransactionCategoryFilterValue>> {
	const query = createOwnerScopedQuery(repository, accountId, bankAccountIds);
	applyBankTransactionFilters(query, {date: {to: addDays(start, -1)}, cashFlows: ['SPENDING']});
	const rows = await query
		.select(SQL_CATEGORY_KEY, 'category')
		.distinct()
		.getRawMany<{category: BankTransactionCategoryFilterValue}>();
	return new Set(rows.map(({category}) => category));
}

export function filterDates(filter: BankTransactionFilter | undefined) {
	return filter?.date ?? filter?.bookingDate;
}

export type ResolvedTransactionFilter = Omit<BankTransactionFilter, 'recurringSeriesKey'> & {
	recurringSeriesKey?: never;
	recurringTransactionIds?: readonly string[];
};

export async function resolveTransactionFilter(
	recurringSeriesService: Pick<RecurringSeriesService, 'findTransactionIds'>,
	accountId: string,
	{recurringSeriesKey, ...filter}: BankTransactionFilter = {},
): Promise<ResolvedTransactionFilter> {
	if (!recurringSeriesKey) return filter;
	return {
		...filter,
		recurringTransactionIds: await recurringSeriesService.findTransactionIds(accountId, recurringSeriesKey),
	};
}

export function applyBankTransactionFilters(
	query: SelectQueryBuilder<BankTransaction>,
	filter: ResolvedTransactionFilter | undefined,
): void {
	if (filter?.recurringTransactionIds) query.andWhereInIds(filter.recurringTransactionIds);
	const date = filterDates(filter);
	if (date?.from) query.andWhere('transaction.date >= :dateFrom', {dateFrom: date.from});
	if (date?.to) query.andWhere('transaction.date <= :dateTo', {dateTo: date.to});
	if (filter?.bankAccountIds && filter.bankAccountIds.length > 0) {
		query.andWhere('bankAccount.id IN (:...bankAccountIds)', {
			bankAccountIds: filter.bankAccountIds,
		});
	}
	if (filter?.bankImportId) {
		query.andWhere('transaction.importId = :bankImportId', {bankImportId: filter.bankImportId});
	}
	const categoryFilters = filter?.categories;
	if (categoryFilters && categoryFilters.length > 0) {
		const categories = categoryFilters.filter((category) => category !== BANK_TRANSACTION_UNCATEGORIZED);
		const categoryConditions = [
			...(categories.length > 0 ? ['transaction.category IN (:...categories)'] : []),
			...(categoryFilters.includes(BANK_TRANSACTION_UNCATEGORIZED) ? [SQL_NO_USABLE_CATEGORY] : []),
		];
		query.andWhere(anyOf(categoryConditions), {categories});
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
		query.andWhere(filter.baseAmount === 'PRESENT' ? SQL_HAS_BASE_AMOUNT : SQL_MISSING_BASE_AMOUNT);
	}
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
				const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
				searchQuery
					.where(`transaction.description ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.counterpartyName ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.remittanceInformation ILIKE :search ESCAPE '\\'`, {search: pattern})
					.orWhere(`transaction.note ILIKE :search ESCAPE '\\'`, {search: pattern});
				const amount = searchedAmount(search);
				if (amount !== null) {
					searchQuery
						.orWhere(`ABS(transaction.amount) = :searchAmount::numeric`, {searchAmount: amount})
						.orWhere(`ABS(${SQL_BASE_AMOUNT}) = :searchAmount::numeric`, {searchAmount: amount});
				}
				const named = searchedDay(search);
				if (named) searchQuery.orWhere(...sqlOnDay(named));
			}),
		);
	}
}

function sqlOnDay({day, month, year}: SearchedDay): [condition: string, parameters: ObjectLiteral] {
	if (year !== null) {
		const searchDate = [String(year).padStart(4, '0'), month, day].map((part) => String(part).padStart(2, '0'));
		return ['transaction.date = :searchDate::date', {searchDate: searchDate.join('-')}];
	}
	return [
		'(EXTRACT(MONTH FROM transaction.date) = :searchMonth AND EXTRACT(DAY FROM transaction.date) = :searchDay)',
		{searchMonth: month, searchDay: day},
	];
}
