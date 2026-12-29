import {z} from 'zod';

import {
	BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
	type BankTransactionCategory,
	type BankTransactionCategoryFilterValue,
} from './categories.js';
import {
	type BankTransactionCashFlowQuery,
	type CashFlowInterval,
	type ComparedSpending,
	type PeriodInterval,
	type PeriodScopable,
	type ReportPeriodQuery,
	type ReportScope,
	type SpendingComparison,
	type Unknown,
	periodScopableReportQuery,
	reportPeriodQueryObject,
	withCustomPeriodEnd,
} from './dashboard.js';
import {type ErrorCopy, errorMessages} from './errors.js';
import {queryNumber} from './query.js';
import {calendarDate, characterText} from './request-fields.js';

/**
 * A merchant group's id: `b_` for a `BRAND` group, `k_` for a `MERCHANT` group. Stable for as long as the company,
 * brand or merchant key is.
 */
export const MERCHANT_GROUP_ID_PATTERN = '^[bk]_[0-9a-f]{32}$';

/**
 * `BRAND` groups every merchant key identified with one company: its own brands and the products it sells under other
 * names. `MERCHANT` is one merchant key, such as a person.
 */
export type MerchantGroupKind = 'BRAND' | 'MERCHANT';

export const MERCHANT_LIST_DEFAULT_LIMIT = 50;
export const MERCHANT_LIST_MAX_LIMIT = 100;
export const MERCHANT_SEARCH_MAX_LENGTH = 200;
export const MERCHANT_RANKING_DEFAULT_LIMIT = 50;
export const MERCHANT_RANKING_MAX_LIMIT = 50_000;

/**
 * Money with one merchant group in the owner's base currency, as decimal strings with two places. Own transfers and
 * currency exchanges never belong to a group; rows without a base amount or direction, left out of totals or on a
 * hidden account are not in it.
 */
export type MerchantGroupListItem = {
	id: string;
	/** The company, or the latest description of the merchant key. */
	name: string;
	kind: MerchantGroupKind;
	/** Path of a logo of the group's brands, null when no confirmed logo exists. */
	logoUrl: string | null;
	/**
	 * The category most of its spending is in, over the rows counted here; without categorized spending, the category
	 * most of the money received is in. Null when neither has a category.
	 */
	mainCategory: BankTransactionCategory | null;
	/** Payments minus refunds; negative when more was refunded than paid. */
	spent: string;
	/** Money received that is not a refund, such as pay or a friend paying back. */
	received: string;
	/** Every row of the group, as the filtered transaction list counts them. */
	count: number;
	lastDate: string | null;
};

/** `GET /merchants` query. */
export type MerchantGroupsQuery = {
	/** Matches the group's name or any of its merchant names. */
	search?: string;
	/** The first and last day (`YYYY-MM-DD`) of the rows to total; all time without them. */
	from?: string;
	to?: string;
	/** Only the rows of one category (or `UNCATEGORIZED`), as the transaction list's category filter selects them. */
	category?: BankTransactionCategoryFilterValue;
	offset?: number;
	limit?: number;
};

/** `GET /merchants`: every group with rows in the range, most spent first. */
export type MerchantGroupsResponse = {
	baseCurrency: string | null;
	merchants: MerchantGroupListItem[];
	total: number;
};

/**
 * `GET /merchants` with a scope: the groups with rows on the scope's accounts, totalled through its last counted day; no
 * merchants when nothing in the days asked for is counted. When the scope carries a period, the rows are of its days,
 * and `from` and `to` narrow them further.
 */
export type ScopedMerchantGroupsResponse = MerchantGroupsResponse & {
	/** Groups of `total` with net spending, which come first in the list. */
	totalWithSpending: number;
	scope: ReportScope;
};

/** One merchant key inside a group. */
export type MerchantGroupVariant = {
	/** The merchant key without its direction. */
	key: string;
	/** The key's latest description. */
	name: string;
	spent: string;
	received: string;
	count: number;
	/** Rows of `count` that totals count. */
	counted: number;
	lastDate: string | null;
};

/** `GET /merchants/:id`: all-time totals of one group. */
export type MerchantGroup = MerchantGroupListItem & {
	baseCurrency: string | null;
	/** Debits only. */
	paid: string;
	/** Refund credits only. */
	refunded: string;
	/** Debits counted in `paid`. */
	paymentCount: number;
	/** `paid` over `paymentCount`, null without payments. */
	averagePayment: string | null;
	firstDate: string | null;
	/** The first and latest day money went out to the merchant; refunds and money received never move them. */
	firstPaymentDate: string | null;
	lastPaymentDate: string | null;
	/**
	 * The first and latest day of the payments in `paymentCount`; without any, of the refunds and money received that
	 * totals count. Null when no total counts a row.
	 */
	firstCountedDate: string | null;
	lastCountedDate: string | null;
	/**
	 * The latest day `GET /merchants/:id/periods` can have a transaction on: of any row on an account that isn't hidden,
	 * rows left out of totals and money received included. Null when every row is on a hidden account.
	 */
	lastShownDate: string | null;
	/**
	 * Rows of `count`, refunds and money received included, that are in no total, each under one reason:
	 * `leftOutOrHidden` when the owner left them out of totals or hid their account, else `missingBaseAmount`.
	 */
	excluded: {missingBaseAmount: number; leftOutOrHidden: number};
	/** Most spent first. */
	variants: MerchantGroupVariant[];
};

/** `GET /merchants/:id/periods` query; the same window rules as cash flow. */
export type MerchantGroupPeriodsQuery = BankTransactionCashFlowQuery;

type MerchantGroupPeriod = {
	start: string;
	end: string;
	complete: boolean;
	spent: string;
	received: string;
	count: number;
};

/** The part of `ScopedMerchantGroupPeriods` without its scope, oldest first. */
export type MerchantGroupPeriods = {
	baseCurrency: string | null;
	interval: CashFlowInterval;
	periods: MerchantGroupPeriod[];
};

/**
 * `GET /merchants/:id/periods`: the group's rows on the accounts counted, like the cash flow. It has every period asked
 * for, each ending at its last day counted, and `spent` and `received` are null when the period is unknown. Each
 * period's `spent` equals the ranking's `spending` for the group over the same days.
 */
export type ScopedMerchantGroupPeriods = Omit<MerchantGroupPeriods, 'periods'> & {
	periods: ScopedMerchantGroupPeriod[];
	scope: ReportScope;
};

export type ScopedMerchantGroupPeriod = Omit<MerchantGroupPeriod, 'spent' | 'received'> &
	Unknown<Pick<MerchantGroupPeriod, 'spent' | 'received'>>;

/** `GET /merchants/ranking` query. */
export type MerchantRankingQuery = ReportPeriodQuery & {
	/** The client's local date, on or after the period's first day. */
	asOf: string;
	/** At most this many groups, the most spent at first. */
	limit?: number;
};

export type MerchantRankingItem = Pick<MerchantGroupListItem, 'id' | 'name' | 'kind' | 'logoUrl'> & {
	/** Every row of the group in the period, as the filtered transaction list counts them. */
	count: number;
	/** The logo's main colour as `#rrggbb`; null without a logo, or when it has too little colour. */
	logoColor: string | null;
	/** As in the merchant list, over the period. */
	mainCategory: BankTransactionCategory | null;
	/** Nothing was paid to it before this period. */
	isNew: boolean;
} & ComparedSpending;

/**
 * The part of `ScopedMerchantRanking` without its scope: groups with net spending in the period, most spent first,
 * against the same earlier periods as `GET /bank-transactions/period-spending`.
 */
export type MerchantRanking = {
	baseCurrency: string | null;
	interval: PeriodInterval;
	start: string;
	end: string;
	/** The last day counted (`ReportScope.through`); null when the period is unknown. */
	through: string | null;
	/** The first days of the periods each comparison averages, oldest first; null without that comparison. */
	comparedPeriods: Record<SpendingComparison, string[] | null>;
	/** What went to every ranked group, before `limit`. */
	spending: string;
	merchants: MerchantRankingItem[];
	/** Groups with net spending in the period, before `limit`. */
	total: number;
};

/**
 * `GET /merchants/ranking`: the groups paid from the accounts counted through the last counted day. `spending` is null
 * when the period is unknown.
 */
export type ScopedMerchantRanking = Omit<MerchantRanking, 'spending'> & {
	spending: string | null;
	/** Groups with spending in a period it is compared with and none in this one, in no order. */
	unspentMerchants: Array<Pick<MerchantRankingItem, 'id' | 'name' | 'kind' | 'logoUrl'> & ComparedSpending>;
	scope: ReportScope;
};

export const merchantGroupsQuerySchema = z.object({
	search: characterText(0, MERCHANT_SEARCH_MAX_LENGTH).optional(),
	from: calendarDate().optional(),
	to: calendarDate().optional(),
	category: z.enum(BANK_TRANSACTION_CATEGORY_FILTER_VALUES).optional(),
	offset: queryNumber(z.int().min(0)).optional(),
	limit: queryNumber(z.int().min(1).max(MERCHANT_LIST_MAX_LIMIT)).optional(),
}) satisfies z.ZodType<MerchantGroupsQuery>;

const merchantRankingQueryObject = reportPeriodQueryObject.extend({
	limit: queryNumber(z.int().min(1).max(MERCHANT_RANKING_MAX_LIMIT)).optional(),
});
export const merchantRankingQuerySchema = withCustomPeriodEnd(
	merchantRankingQueryObject,
) satisfies z.ZodType<MerchantRankingQuery>;
export const scopableMerchantRankingQuerySchema = periodScopableReportQuery<MerchantRankingQuery>(
	merchantRankingQueryObject,
) satisfies z.ZodType<PeriodScopable<MerchantRankingQuery, keyof ReportPeriodQuery>>;

/** Why a merchant request answered 404: the merchant has none of the owner's transactions, or no logo is stored for it. */
export type MerchantErrorCode = 'merchant_not_found' | 'merchant_logo_not_found';

export const MERCHANT_ERROR_COPY = {
	merchant_not_found: {
		title: "Couldn't find this merchant",
		description: 'There are no transactions with this merchant, or its name changed.',
	},
} satisfies Partial<Record<MerchantErrorCode, ErrorCopy>>;

export const MERCHANT_ERROR_MESSAGES: Record<MerchantErrorCode, string> = {
	...errorMessages(MERCHANT_ERROR_COPY),
	merchant_logo_not_found: "Couldn't find this merchant's logo.",
};
