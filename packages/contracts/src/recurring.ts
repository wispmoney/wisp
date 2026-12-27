import type {BankTransactionCategory} from './categories.js';
import {z} from 'zod';

import {type PeriodScopable, type ReportScope, type Scopable, periodScopable, scopable} from './dashboard.js';
import {calendarDate, yearMonth} from './request-fields.js';

/** A recurring series' `key`: 32 lowercase hex digits. */
export const RECURRING_SERIES_KEY_PATTERN = '^[0-9a-f]{32}$';

export const RECURRING_CADENCES = ['WEEKLY', 'FOUR_WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export type RecurringCadence = (typeof RECURRING_CADENCES)[number];

export const RECURRING_AMOUNT_KINDS = ['FIXED', 'VARIABLE'] as const;
export type RecurringAmountKind = (typeof RECURRING_AMOUNT_KINDS)[number];

export const RECURRING_SERIES_STATUSES = ['ACTIVE', 'ENDED'] as const;
export type RecurringSeriesStatus = (typeof RECURRING_SERIES_STATUSES)[number];

export const RECURRING_SERIES_FLAGS = ['LATE', 'HIGHER_THAN_USUAL'] as const;
export type RecurringSeriesFlag = (typeof RECURRING_SERIES_FLAGS)[number];

export const RECURRING_SERIES_DIRECTIONS = ['EXPENSE', 'INCOME'] as const;
export type RecurringSeriesDirection = (typeof RECURRING_SERIES_DIRECTIONS)[number];

/** `GET /recurring-series` and `GET /recurring-series/summary` query. */
export type RecurringSeriesQuery = {
	/**
	 * The client's local date (`YYYY-MM-DD`). Payments count, and late and ended are judged, through the common covered
	 * day of the accounts counted (`commonCoveredDay`), or through this date while none of them has data.
	 */
	asOf: string;
};

/** `PATCH /recurring-series/:key/hidden` body. */
export type RecurringSeriesHiddenUpdate = {
	/** `true` marks the series as not recurring; `false` shows it again. */
	hidden: boolean;
};

/** `PATCH /recurring-series/:key/cancelled` body. */
export type RecurringSeriesCancelledUpdate = {
	/**
	 * The client's local date on the day the owner cancelled the bill. The bill counts as ended from then on, whatever is
	 * paid later. `null` takes the cancellation back, and the bill stays listed. Only a bill can be cancelled.
	 */
	cancelledOn: string | null;
	/**
	 * Every payment dated after `cancelledOn` the owner has answered with "It was the last one": those move from
	 * `paidSince` to `answered`. The list replaces the stored one; left out, it is empty.
	 */
	answered?: string[];
};

/** `PATCH /recurring-series/:key/continuation` body. */
export type RecurringContinuationUpdate = {
	/** `false` splits a joined series into its two histories; `true` joins them again. */
	linked: boolean;
};

/** The earlier history a series continues: joined with it, or kept apart because the owner unlinked them. */
export type RecurringContinuation = {
	previousName: string;
	previousFirstDate: string;
	previousLastDate: string;
	/** `false` once unlinked; linking again joins them. */
	linked: boolean;
};

/** A fixed price's recent change. */
export type RecurringPriceChange = {
	/** Signed difference, e.g. "1.50" or "-3.50". */
	amount: string;
	/** Date of the first payment at the new price. */
	since: string;
};

/** Consecutive payments at one shown price; a one-off charge or a few cents of drift stays in its run. */
export type RecurringPriceRun = {
	/** The price shown at the run's last payment. */
	amount: string;
	/** Dates of the run's first and last payment. */
	from: string;
	to: string;
	count: number;
};

/** A variable amount's lowest and highest recent payment. */
export type RecurringAmountRange = {low: string; high: string};

export type RecurringPayment = {date: string; amount: string};

/** A payment dated after the day its bill was cancelled. `date` is when it was made, `amount` positive. */
export type RecurringPaidSince = {id: string; date: string; amount: string};

/** The owner cancelled the bill. */
export type RecurringCancellation = {
	/** The day they said so. */
	on: string;
	/**
	 * The payments since that the owner hasn't answered yet, oldest first, also ones after the day the lists count
	 * through.
	 */
	paidSince: RecurringPaidSince[];
	/** Ids of the payments since that the owner answered. */
	answered: string[];
};

/**
 * A detected series of payments. Amounts are positive decimal strings with two places; `monthlyEquivalent` is in the
 * owner's base currency.
 */
export type RecurringSeries = {
	key: string;
	name: string;
	direction: RecurringSeriesDirection;
	cadence: RecurringCadence;
	amountKind: RecurringAmountKind;
	currency: string;
	/** A fixed price, or the median of a variable amount's recent payments. */
	typicalAmount: string;
	latestAmount: string;
	/**
	 * This month's cost: the usual amount per month, or what a variable monthly bill was paid in the month of its latest
	 * payment. Null until every payment in the series has a base-currency amount.
	 */
	monthlyEquivalent: string | null;
	/** Set for a variable amount. */
	amountRange: RecurringAmountRange | null;
	/** A variable amount's recent payments, oldest first; empty for a fixed price. */
	recentPayments: RecurringPayment[];
	transactionCount: number;
	firstDate: string;
	lastDate: string;
	nextExpectedDate: string;
	/**
	 * A monthly, quarterly or yearly rhythm's day of the month, which `nextExpectedDate` clamps in shorter months. A
	 * payment pays the month of the nearest such day. Null for a weekly or four-weekly rhythm.
	 */
	anchorDay: number | null;
	status: RecurringSeriesStatus;
	flags: RecurringSeriesFlag[];
	/** Set until the new price has been paid three times. */
	priceChange: RecurringPriceChange | null;
	/** A fixed price's payments, all of them, as runs of one shown price, oldest first; null for a variable amount. */
	priceHistory: RecurringPriceRun[] | null;
	/** The owner marked it as not recurring; it is left out of totals. */
	hidden: boolean;
	/** Set for a bill the owner cancelled, which is always `ENDED`. */
	cancellation: RecurringCancellation | null;
	/** Set while the series continues an earlier history, linked or unlinked. */
	continuation: RecurringContinuation | null;
	/** The latest payment's category. */
	category: BankTransactionCategory | null;
	/**
	 * The account the latest counted payment came from. When that is not one of the scope's accounts, the one the latest
	 * payment came from.
	 */
	bankAccountId: string;
	/** Path of the latest payment's merchant logo on the API; null when no trusted logo exists. */
	merchantLogoUrl: string | null;
	/**
	 * What a counted series paid and still owes in `asOf`'s calendar month; null for a hidden or ended series. A cancelled
	 * one keeps what it paid and owes nothing.
	 */
	thisMonth: RecurringSeriesThisMonth | null;
	/** The calendar month after `asOf`'s: what a counted series paid early for it, and the payments it expects then. */
	nextMonth: RecurringSeriesThisMonth | null;
	/**
	 * The payments a counted series expects after `nextMonth`, oldest first, through the last of the
	 * `RECURRING_UPCOMING_DAYS` days from `asOf`. Only the end of January reaches a third month, so it is empty on every
	 * other day.
	 */
	dueAfterNextMonth: RecurringDuePayment[];
};

/**
 * A payment made for a calendar month: its booking date, which can fall a few days into the month before, and its amount
 * in the base currency, null until converted.
 */
export type RecurringPaidPayment = {date: string; amount: string | null};

/**
 * A payment still expected this month: its expected date and the usual amount in the base currency (null when not
 * known yet). `late` once the common covered day is after the date, so a payment the data hasn't reached yet waits; a
 * late payment from last month stays due this month.
 */
export type RecurringDuePayment = {date: string; amount: string | null; late: boolean};

/** The days from `asOf`, itself included, whose expected payments `GET /recurring-series` always holds. */
export const RECURRING_UPCOMING_DAYS = 30;

/** One series' calendar month: the list's `thisMonth.paid` and `remaining` add these amounts up. */
export type RecurringSeriesThisMonth = {
	/** Oldest first; empty when nothing was paid yet. */
	paid: RecurringPaidPayment[];
	/** Oldest first, late ones first; empty when nothing more is expected before the month ends. */
	due: RecurringDuePayment[];
};

/**
 * One direction's calendar month in the base currency: what its counted series paid so far, and their usual amount
 * for each payment still expected before the month ends, late ones included.
 */
export type RecurringThisMonth = {
	/** `YYYY-MM` of `asOf`. */
	month: string;
	paid: string;
	remaining: string;
};

/** One direction's usual amount for every payment its counted series are expected to make next month. */
export type RecurringNextMonth = {
	/** `YYYY-MM` of the calendar month after `asOf`. */
	month: string;
	remaining: string;
};

/** One direction's series and total. */
export type RecurringSeriesList = {
	/** Shown before hidden; active before ended; larger monthly cost first. */
	series: RecurringSeries[];
	/** Monthly cost of shown active series that have a base amount. */
	monthlyTotal: string;
	/** Shown active series left out of the total because a payment is not converted yet. */
	unconvertedCount: number;
	thisMonth: RecurringThisMonth;
	nextMonth: RecurringNextMonth;
	baseCurrency: string | null;
};

/** The part of `ScopedRecurringSeriesLists` without its scope: bills and income, from one read. */
export type RecurringSeriesLists = {
	expenses: RecurringSeriesList;
	income: RecurringSeriesList;
};

/** What a line about one change or event of a series shows of it. */
export type RecurringSeriesLine = Pick<
	RecurringSeries,
	| 'key'
	| 'name'
	| 'direction'
	| 'currency'
	| 'amountKind'
	| 'typicalAmount'
	| 'latestAmount'
	| 'category'
	| 'merchantLogoUrl'
>;

/** `GET /recurring-series/changes` query. */
export type RecurringChangesQuery = {
	/** `YYYY-MM`. With a report scope, the owner's month that starts in it; a period in the scope replaces it. */
	month: string;
	/** The client's local date; a running month counts through the same day as `RecurringSeriesQuery`'s `asOf`. */
	asOf: string;
};

/** A bill that changed in a month. `amount` is its price from then on, which a later change leaves as it is. */
export type RecurringChange =
	/** Only a fixed price changes. */
	| {kind: 'PRICE_CHANGE'; series: RecurringSeriesLine; priceChange: RecurringPriceChange; amount: string}
	/** `firstDate`: the series' first payment. A variable amount is its usual one. */
	| {kind: 'NEW_SERIES'; series: RecurringSeriesLine; firstDate: string; amount: string};

/**
 * `GET /recurring-series/changes`: the bills whose price changed in a month, then the ones first paid in it, each with
 * the larger monthly cost first. Ended bills count, hidden ones don't. With a report scope, the bills whose latest payment
 * came from its accounts, over its period; `month` is then the calendar month the period's first day is in.
 */
export type RecurringChanges = {month: string; changes: RecurringChange[]};

/** What a summary shows of a counted series: its next payment and flags. */
export type RecurringSeriesBrief = Pick<
	RecurringSeries,
	| 'key'
	| 'name'
	| 'direction'
	| 'nextExpectedDate'
	| 'typicalAmount'
	| 'amountKind'
	| 'currency'
	| 'category'
	| 'bankAccountId'
	| 'merchantLogoUrl'
	| 'flags'
>;

/** The part of `ScopedRecurringSummary` without its scope. */
export type RecurringSummary = {
	/** The bills and income lists' monthly totals. */
	expenseMonthlyTotal: string;
	incomeMonthlyTotal: string;
	/** The bills and income lists' `thisMonth`. */
	expenseThisMonth: RecurringThisMonth;
	incomeThisMonth: RecurringThisMonth;
	/** The three soonest next payments of shown active series, bills and income together. */
	upcoming: RecurringSeriesBrief[];
	/** Shown active bills that are late or higher than usual, in the bills list's order. */
	flagged: RecurringSeriesBrief[];
	/** Each list's shown active series left out of its total because a payment is not converted yet. */
	expenseUnconvertedCount: number;
	incomeUnconvertedCount: number;
	baseCurrency: string | null;
};

/**
 * `GET /recurring-series`: the series whose latest payment came from one of the scope's accounts (without a scope, every
 * shown account), each with its whole history. The scope describes the calendar month of `asOf`; each series and this
 * and next month's figures count payments through the day `asOf` counts through, so a payment after that day is still
 * expected and due.
 */
export type ScopedRecurringSeriesLists = RecurringSeriesLists & {scope: ReportScope};

/** `GET /recurring-series/summary`, over the same series as the lists. */
export type ScopedRecurringSummary = RecurringSummary & {scope: ReportScope};

/** The most days `GET /recurring-series/expected` answers for at once. */
export const RECURRING_EXPECTED_MAX_DAYS = 366;

/** `GET /recurring-series/expected` query. */
export type RecurringExpectedQuery = RecurringSeriesQuery & {
	/** `YYYY-MM-DD`, the range's first and last day, at most `RECURRING_EXPECTED_MAX_DAYS` days. */
	from: string;
	to: string;
};

/** One payment a counted series is expected to make. */
export type RecurringExpectedPayment = {
	date: string;
	/** The series' usual amount in the base currency; null when not known yet. */
	amount: string | null;
	series: RecurringSeriesBrief;
};

/**
 * The part of `ScopedRecurringExpectedPayments` without its scope: every payment the counted series (shown, and active
 * on the day `asOf` counts through) are expected to make from `from` through `to`, oldest first. A series' expected
 * days start at its next payment, so a late payment dated before `from` is not among them, and a payment made early for
 * a later month is not expected again.
 */
export type RecurringExpectedPayments = {
	from: string;
	to: string;
	payments: RecurringExpectedPayment[];
	/** The payments' known amounts added up, per direction. */
	expenseTotal: string;
	incomeTotal: string;
	baseCurrency: string | null;
};

/** `GET /recurring-series/expected`, over the same series as the lists; the scope describes every day through `asOf`. */
export type ScopedRecurringExpectedPayments = RecurringExpectedPayments & {scope: ReportScope};

export const recurringSeriesQuerySchema = z.object({asOf: calendarDate()}) satisfies z.ZodType<RecurringSeriesQuery>;
export const scopableRecurringSeriesQuerySchema = scopable(recurringSeriesQuerySchema) satisfies z.ZodType<
	Scopable<RecurringSeriesQuery>
>;
export const scopableRecurringExpectedQuerySchema = scopable(
	recurringSeriesQuerySchema.extend({from: calendarDate(), to: calendarDate()}),
) satisfies z.ZodType<Scopable<RecurringExpectedQuery>>;
export const recurringChangesQuerySchema = z.object({
	month: yearMonth(),
	asOf: calendarDate(),
}) satisfies z.ZodType<RecurringChangesQuery>;
export const scopableRecurringChangesQuerySchema = periodScopable<RecurringChangesQuery, 'month'>(
	recurringChangesQuerySchema,
	['month'],
) satisfies z.ZodType<PeriodScopable<RecurringChangesQuery, 'month'>>;
export const recurringSeriesHiddenUpdateSchema = z.object({
	hidden: z.boolean(),
}) satisfies z.ZodType<RecurringSeriesHiddenUpdate>;
export const recurringSeriesCancelledUpdateSchema = z.object({
	cancelledOn: calendarDate().nullable(),
	answered: z.array(z.uuid()).optional(),
}) satisfies z.ZodType<RecurringSeriesCancelledUpdate>;
export const recurringContinuationUpdateSchema = z.object({
	linked: z.boolean(),
}) satisfies z.ZodType<RecurringContinuationUpdate>;

/** Why a recurring payment request was refused: it isn't the owner's (`recurring_not_found`, 404), or its continuation changed since it was read (`recurring_changed`, 409). */
export type RecurringErrorCode = 'recurring_not_found' | 'recurring_changed';

export const RECURRING_ERROR_MESSAGES: Record<RecurringErrorCode, string> = {
	recurring_not_found: "Couldn't find this recurring payment.",
	recurring_changed: 'This recurring payment changed. Try again.',
};
