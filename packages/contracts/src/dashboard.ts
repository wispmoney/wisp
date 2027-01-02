import {z} from 'zod';

import type {BankTransactionCategory, BankTransactionCategoryFilterValue} from './categories.js';
import {calendarDate, yearMonth} from './request-fields.js';

/**
 * Weeks start on Monday. Without a report scope a month is a calendar month; with one it starts on the owner's
 * `monthStartDay`. Quarters and years are made of those months, a year starting with January's.
 */
export const CASH_FLOW_INTERVALS = ['week', 'month', 'quarter', 'year'] as const;
export type CashFlowInterval = (typeof CASH_FLOW_INTERVALS)[number];
/** The balance trend also reads day ends, over a short range. */
const BALANCE_TREND_INTERVALS = ['day', ...CASH_FLOW_INTERVALS] as const;
export type BalanceTrendInterval = (typeof BALANCE_TREND_INTERVALS)[number];
/** The most periods one cash-flow, balance-trend, breakdown or merchant-periods request may cover. */
export const MAX_RANGE_PERIODS = {day: 92, week: 104, month: 240, quarter: 80, year: 20} as const satisfies Record<
	BalanceTrendInterval,
	number
>;

/** `GET /bank-transactions/summary` query. */
export type BankTransactionSummaryQuery = {
	/** `YYYY-MM`. With a report scope, the owner's month that starts in it; its days are counted from its first. */
	month: string;
	/** The client's local date; no day after it is counted. */
	asOf: string;
};

/** `GET /bank-transactions/cash-flow` query. */
export type BankTransactionCashFlowQuery = {
	interval: CashFlowInterval;
	/** Any day in the first period; the period starts on the first day of its week, month, quarter or year. */
	from: string;
	/** The last day to count, on or before `asOf`. */
	to: string;
	/** The client's local date. A period is complete only once it has ended before this day. */
	asOf: string;
};

/** `GET /bank-transactions/balance-trend` query: the cash-flow query, plus day ends over a short range. */
export type BankBalanceTrendQuery = Omit<BankTransactionCashFlowQuery, 'interval'> & {
	interval: BalanceTrendInterval;
	/**
	 * The periods go on after the last day the accounts all cover (`scope.heldBackBy`) through `to`, each account that is
	 * behind with the balance of its own last covered day. The period that day is in is split: one ends on it, the next
	 * starts the day after. Without it they end on that day.
	 */
	afterCoveredDays?: 'carryOn';
};

export type SpendingPaceDay = {day: number; spending: string; cumulative: string};
export type BaselineTotal = {average: string; low: string | null; high: string | null};
export type BaselineDay = {day: number} & BaselineTotal;

export type BankTransactionSummaryCategory = {
	category: BankTransactionCategoryFilterValue;
	spending: string;
	count: number;
	/** Through the same day as `through` in each month until this one has ended, then whole months. */
	baselineAverage: string | null;
};

/**
 * The part of `ScopedBankTransactionSummary` without its period and scope. Money fields are decimal strings with two
 * places in the owner's base currency.
 */
export type BankTransactionSummary = {
	month: string;
	/** The last day counted (`ReportScope.through`); null when the period is unknown, and nothing is compared. */
	through: string | null;
	daysInMonth: number;
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	totals: {spending: string; income: string; net: string; ownTransfers: string};
	/** Rows in the period left out of the totals. */
	excluded: {missingBaseAmount: number};
	daily: SpendingPaceDay[];
	/** The months the usual pace averages (`UsualPace`); empty, with its figures null, while there are too few. */
	baseline: {
		months: string[];
		daily: BaselineDay[];
		/** Through the same day as `through` in each month until this one has ended, then whole months. */
		spendingByThrough: string | null;
		/** Same comparison period as spendingByThrough. */
		spendingRangeByThrough: {low: string; high: string} | null;
		/** Through the same day as `through` in each month until this one has ended, then whole months. */
		incomeByThrough: string | null;
	};
	categories: BankTransactionSummaryCategory[];
};

/** How much of a calendar period the owner's data covers: every day of it, some, or none, whose zeros are unknown. */
export type PeriodCoverage = 'whole' | 'part' | 'none';

type BankTransactionCashFlowPeriod = {
	/** First day of the period: the first day of its week, month, quarter or year. */
	start: string;
	/** Last day counted (`ReportScope.through`): the period's last day, or an earlier one. */
	end: string;
	/** True once the period is counted through its last day, before `asOf`, with no day of it missing. */
	complete: boolean;
	/** Over the whole calendar period, so one still running is at most `part` until its last day. */
	covered: PeriodCoverage;
	spending: string;
	income: string;
	net: string;
};

/** The part of `ScopedBankTransactionCashFlow` without its scope: totals per period, oldest first. */
export type BankTransactionCashFlow = {
	baseCurrency: string | null;
	interval: CashFlowInterval;
	periods: BankTransactionCashFlowPeriod[];
};

export type BankBalanceTrendPeriod = {
	/** First day of the period: the day itself, or the first day of its week, month, quarter or year. */
	start: string;
	/** The day the balances are for: the period's last day, or the last day counted when that is earlier. */
	end: string;
	/** True once the period is counted through its last day, before `asOf`. */
	complete: boolean;
	/**
	 * Sum of the shown accounts' balances; null when one with history by then has no exchange rate or no known balance
	 * on that day, or when only hidden accounts have history by then. Hidden accounts count in no total, nor do accounts without a balance
	 * today.
	 */
	total: string | null;
	/**
	 * How many shown accounts have no known balance on that day: their history starts later, with a balance that isn't
	 * zero, or the day lies in or before a gap in their transactions that no stated balance covers. A change between two
	 * periods is real only when the same accounts are `unknown` in both.
	 */
	unknownBalances: number;
	/**
	 * Every connected account, hidden ones too, or the accounts a report scope names. `balance` is in the reporting
	 * currency, null where `ownBalance` is or without a rate. `ownBalance` is in the account's own `currency`, null
	 * before its history starts and on a day its balance is not known. `unknown` marks the accounts `unknownBalances`
	 * counts. An account without a balance today has one
	 * only on days a removed bank covered.
	 */
	accounts: Array<{id: string; balance: string | null; ownBalance: string | null; unknown: boolean}>;
};

/** The part of `ScopedBankBalanceTrend` without its scope: combined balance at the end of each period, oldest first. */
export type BankBalanceTrend = {
	baseCurrency: string | null;
	interval: BalanceTrendInterval;
	/** Every period from the first one an account counted covers through the last day counted. */
	periods: BankBalanceTrendPeriod[];
};

type BreakdownInterval = CashFlowInterval;
/** The periods a compared report reads: a week, month, quarter or year, or a custom range of days. */
export const PERIOD_INTERVALS = [...CASH_FLOW_INTERVALS, 'custom'] as const;
export type PeriodInterval = (typeof PERIOD_INTERVALS)[number];
/**
 * `category`: spending (net of refunds) by category; `source`: income by merchant, or by name without one; `allCategories`: every transaction
 * by its category in either direction, as the list's category filter matches them. Without a scope, `allCategories`
 * counts like the list instead of by `ReportScope`'s day rule: every account, hidden ones too, through `to`, answered
 * as a `BankTransactionBreakdown`.
 */
export const BREAKDOWN_DIMENSIONS = ['category', 'source', 'allCategories'] as const;
type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

/** `GET /bank-transactions/breakdown` query. */
export type BankTransactionBreakdownQuery = BankTransactionCashFlowQuery & {by: BreakdownDimension};

export type BankTransactionBreakdownPart = {
	/** The category (`UNCATEGORIZED` for a row with none or one the AI could not place), or for income the source: its merchant group, else its merchant key or display name, which the list's `incomeSource` filter takes. */
	key: string;
	/** The category again, or the source's name: its merchant's, else its most common display name. */
	label: string;
	/**
	 * Spending is positive; a part that only holds refunds is negative. `allCategories` keeps the ledger's sign (money
	 * in positive) and leaves rows without a base-currency amount out of the amount but not the count.
	 */
	amount: string;
	count: number;
	/** Sources only: the merchant's logo, null without a merchant or a trusted one. */
	merchantLogoUrl?: string | null;
	/** Sources only: the latest income's category. */
	category?: BankTransactionCategory | null;
	/**
	 * Sources only: the merchant group the list's `merchantGroup` filter takes. A group is one source, whatever names it
	 * pays under. Null for income without a merchant group.
	 */
	merchantGroupId?: string | null;
};

export type BankTransactionBreakdownPeriod = {
	/** First day of the period: the first day of its week, month, quarter or year. */
	start: string;
	/** As in `BankTransactionCashFlowPeriod`. */
	end: string;
	/** As in `BankTransactionCashFlowPeriod`. */
	complete: boolean;
	/** The period's spending or income, equal to cash flow's for the same period; under `allCategories`, its parts' net. */
	total: string;
	/** Largest first; parts that net to zero are left out, except under `allCategories`, which keeps every row. */
	parts: BankTransactionBreakdownPart[];
};

/**
 * The part of `ScopedBankTransactionBreakdown` without its scope: spending by category or income by source per period,
 * oldest first. Also the whole answer for `allCategories` without a scope, from the first period with a transaction.
 */
export type BankTransactionBreakdown = {
	baseCurrency: string | null;
	interval: BreakdownInterval;
	by: BreakdownDimension;
	periods: BankTransactionBreakdownPeriod[];
};

/**
 * What a period's spending can be compared with: the usual period, the one before it, or a month's or quarter's year
 * before. A custom range is compared only with the one before, a range as long ending the day before it.
 */
export const SPENDING_COMPARISONS = ['usual', 'previous', 'lastYear'] as const;
export type SpendingComparison = (typeof SPENDING_COMPARISONS)[number];

/** `GET /bank-transactions/period-spending` query. */
export type PeriodSpendingQuery = ReportPeriodQuery & {
	/** The client's local date, on or after the period's first day. */
	asOf: string;
};

/**
 * Spending in the period and in what it is compared with: whole periods once the period has ended, else each through
 * the same date as `through`. A figure is null without that comparison, and always for a row whose earlier spending
 * says nothing (refunds, uncategorized).
 */
export type ComparedSpending = {spending: string} & Record<SpendingComparison, string | null>;

export type PeriodSpendingCategory = {
	category: BankTransactionCategoryFilterValue;
	count: number;
	/** Nothing was spent on it before this period. Never for refunds and uncategorized. */
	isNew: boolean;
} & ComparedSpending;

/**
 * The part of `ScopedPeriodSpending` without its scope: a period's spending by category, against earlier periods. Only
 * complete periods are compared with: ones the data covers from the first day to the last.
 */
export type PeriodSpending = {
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	interval: PeriodInterval;
	start: string;
	end: string;
	/** The last day counted (`ReportScope.through`); null when the period is unknown. */
	through: string | null;
	/** The first transaction of the accounts counted; null without any. */
	firstDate: string | null;
	/** The common covered day of the accounts counted, also after `end`; null with none. */
	lastCoveredDay: string | null;
	/**
	 * The first days of the periods each comparison averages, oldest first, and their whole spending. Usual is null under
	 * `MIN_USUAL_PERIODS` complete periods and for a custom range, `lastYear` for a week, a year and a custom range, and
	 * all of them without a counted day.
	 */
	comparisons: Record<SpendingComparison, {periods: string[]; wholePeriod: string} | null>;
	total: ComparedSpending;
	/** Largest first, refunds last; they add up to the total. One that nets to zero is left out. */
	categories: PeriodSpendingCategory[];
	/** Categories with nothing spent in the period and something in a period it is compared with, in no order. */
	unspentCategories: Array<Pick<PeriodSpendingCategory, 'category'> & ComparedSpending>;
};

/** `GET /bank-transactions/review-counts`. */
export type BankTransactionReviewCounts = {
	needsReview: number;
	categorizationFailed: number;
	categorizing: number;
	missingBaseAmount: number;
	/**
	 * Uncategorized rows, each counted once: those the AI could not place, those whose categorization failed and those
	 * skipped with AI categorization off. Waiting and categorizing rows are not among them.
	 */
	uncategorized: number;
	/** When the newest of the `uncategorized` rows came into Wisp, whatever its booking date; null when there are none. */
	uncategorizedNewestAt: string | null;
	/** Rows with no category yet that are past the AI allowance and wait to be categorized. */
	waiting: number;
	/** `YYYY-MM-DD`: the day the first waiting rows are categorized; null when none wait. */
	waitingUntil: string | null;
	/** `YYYY-MM-DD`: the day the last waiting rows are categorized; null when none wait. */
	waitingLast: string | null;
};

/**
 * `GET /bank-transactions/counts`: how many of the owner's transactions on shown accounts each category and each tag
 * has, over all dates. A category counts the rows the list's category filter finds for it, `UNCATEGORIZED` included;
 * a row with no category of either kind, such as a currency exchange, counts in none. A category or tag without any is
 * left out. Both are in key order.
 */
export type BankTransactionCounts = {
	categories: Array<{category: BankTransactionCategoryFilterValue; transactionCount: number}>;
	tags: Array<{tagId: string; transactionCount: number}>;
};

/** `GET /bank-transactions/totals`: totals over all filtered rows, as decimal base-currency strings. */
export type BankTransactionTotals = {
	baseCurrency: string | null;
	spending: string;
	income: string;
	net: string;
	count: number;
	excluded: {missingBaseAmount: number};
};

/** One day of `GET /bank-transactions/day-totals`, on the totals' definitions. */
export type BankTransactionDayTotal = {
	/** `YYYY-MM-DD`, the day the list dates the rows by. */
	date: string;
	spending: string;
	income: string;
	net: string;
	/** Every filtered row of the day, also those that count in no total. */
	count: number;
};

/** `GET /bank-transactions/day-totals`: the totals of each day with filtered rows, newest first. */
export type BankTransactionDayTotals = {
	baseCurrency: string | null;
	days: BankTransactionDayTotal[];
};

/** `GET /bank-transactions/spending-pace` and `GET /bank-connections/coverage` query. */
export type HomeReadQuery = {
	/** The client's local date: the month it falls in is this month, and no day after it counts. */
	asOf: string;
};

/** How many complete months before this one the usual pace averages, at most. */
export const USUAL_PACE_MONTHS = 6;
/** How many complete periods before it a period's usual spending averages, at most. */
export const USUAL_PERIODS = {week: 6, month: USUAL_PACE_MONTHS, quarter: 4, year: 3} as const satisfies Record<
	CashFlowInterval,
	number
>;
/** A period's usual spending is left out while fewer complete periods than this exist. */
export const MIN_USUAL_PERIODS = 2;

/**
 * The usual pace: the average of the complete months before this one (the newest `USUAL_PACE_MONTHS` at most), each
 * month's spending added up day by day. A shorter month holds its last day's total to the end of this one. A month
 * from the first covered day through the last is complete unless one account's own data misses days of it, and a
 * month with neither a covered day nor a transaction stays out.
 */
export type UsualPace = {
	/** `YYYY-MM`, oldest first. */
	months: string[];
	/** Every day of this month; `average` is the usual spending up to and including that day. */
	daily: BaselineDay[];
	/** The usual spending up to the last covered day's day of the month. */
	byLastCoveredDay: string;
	/** The usual spending over a whole month as long as this one. */
	month: string;
};

/**
 * The part of `ScopedSpendingPace` without its period and scope: this month's spending, added up day by day through the
 * last covered day, against the usual pace. Money fields are decimal strings with two places in the reporting currency,
 * counted by the same rule as every other total.
 */
export type SpendingPace = {
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	/** `YYYY-MM` of `asOf`; with a report scope, of the first day of the owner's month `asOf` is in. */
	month: string;
	daysInMonth: number;
	/** The common covered day of the accounts counted, never after `asOf`; null without any. */
	lastCoveredDay: string | null;
	/** One entry per day of this month through the last covered day; empty when that day is before this month. */
	daily: SpendingPaceDay[];
	/**
	 * The runs of this month's days before `asOf` no data covers, as days of the month (both included), oldest first:
	 * their spending is unknown, not zero. They can lie after the last covered day, past the end of `daily`.
	 */
	uncovered: Array<{from: number; to: number}>;
	/** Spending and income this month through the last covered day. */
	spending: string;
	income: string;
	/** Null while fewer than `MIN_USUAL_PERIODS` complete months exist. */
	usual: UsualPace | null;
};

/** A run of days, both included (`YYYY-MM-DD`). */
export type DateRange = {from: string; to: string};

/** Where an account's data comes from: its bank's sync, or statement files. */
export type DataCoverageSource = 'sync' | 'file';

export type DataCoverageAccount = {
	bankAccountId: string;
	source: DataCoverageSource;
	/** The first day the account's data covers, also when it is before the window; null when nothing covers it yet. */
	coveredFrom: string | null;
	/** The newest day the account's data covers, not after `asOf`; null when nothing covers it yet. */
	coveredThrough: string | null;
	/** The days of the window the account's data covers, oldest first, apart and not touching. */
	ranges: DateRange[];
	/**
	 * `from` is the first day the account counts in balances, which can be later than `coveredFrom`. `opensWithMoney` is
	 * true when it held money just before, or that isn't known, so a sum of balances jumps on that day; always false for
	 * the owner's oldest account. Null without a balance today.
	 */
	balance: {from: string; opensWithMoney: boolean} | null;
};

/** The days `GET /bank-connections/coverage` covers: the 30 days ending on `asOf`. */
export const DATA_COVERAGE_DAYS = 30;

/**
 * `GET /bank-connections/coverage`: which of the last `DATA_COVERAGE_DAYS` days each account's data covers: from its
 * first transaction, or the earlier day its sync coverage starts, through its last covered day, the newer of its last
 * successful transaction fetch and its newest import, without the gaps something recorded (between imported statements,
 * before a reconnect).
 */
export type DataCoverage = {
	/** The window, both days included. */
	from: string;
	to: string;
	/** The newest of the accounts' `coveredThrough`. */
	lastCoveredDay: string | null;
	accounts: DataCoverageAccount[];
};

/**
 * How far a report counts. `commonCoveredDay`: through the earliest of its accounts' last covered days, leaving aside
 * an account more than `MAX_DAYS_BEHIND` days behind `asOf` or without data.
 */
const REPORT_COUNT_THROUGH = ['commonCoveredDay'] as const;
type ReportCountThrough = (typeof REPORT_COUNT_THROUGH)[number];
/** An account whose last covered day is further than this behind the request's date is out of date. */
export const MAX_DAYS_BEHIND = 35;

/** A report's period: a week, month, quarter or year, or a custom range of days. */
export type ReportPeriodQuery = {
	interval: PeriodInterval;
	/** Any day in the period; the first day of a custom range. */
	period: string;
	/** The last day of a custom range, on or after `period`; only with `custom`. */
	to?: string;
};

/** The most days a custom range in a report scope covers, about ten years: the summary answers one entry a day. */
export const REPORT_CUSTOM_PERIOD_MAX_DAYS = 3660;

/** What a report covers, sent as `scope[...]` query parameters. Without it a report counts every shown account. */
export type ReportScopeQuery = {
	countThrough: ReportCountThrough;
	/**
	 * The accounts to count; left out, every shown one. An empty selection is refused (400), so a client with nothing
	 * selected sends it empty (`scope[bankAccountIds]=`) rather than leaving it out. A hidden account is refused (400),
	 * except by the balance trend when it is the only one named. One that is not the owner's answers 404.
	 */
	bankAccountIds?: string[];
} & Partial<ReportPeriodQuery>;
/**
 * A report query that takes a scope. When the scope carries a period (`scope[interval]` and `scope[period]`), every
 * read counts that period and its own period fields are refused (400), so a total, its chart, breakdown and
 * transactions can't be asked for different days: the summary's `month`, the compared reads' `interval`, `period`
 * and `to`, and the charts' `from` and `to`, whose periods (`interval`) then split it, the first and last cut to its
 * days; a period's `covered` still describes its whole calendar period. Recurring payments keep calendar months and
 * ignore it.
 */
export type Scopable<Query> = Query & {scope?: ReportScopeQuery};
/** `Scopable<Query>` whose `Keys` are left out when the scope carries the period. */
export type PeriodScopable<Query, Keys extends keyof Query> = Omit<Query, Keys> &
	Partial<Pick<Query, Keys>> & {scope?: ReportScopeQuery};

/**
 * What a report counted: the transactions of `bankAccountIds` (without a scope, every shown account) dated `from`
 * through `through`, whether or not a day among them is covered. Every report, with or without a scope, counts through
 * the common covered day of its accounts.
 */
export type ReportScope = {
	bankAccountIds: string[];
	/** The first day asked for; null when the request named none. */
	from: string | null;
	/**
	 * The last day counted: the period's own last, or the last day the accounts all cover when that is earlier. Null when
	 * the period starts after that day. A total is null then, and also for a period with neither a covered day nor a
	 * transaction of any kind in the accounts counted: unknown, not zero. Such a period is in no usual figure either.
	 */
	through: string | null;
	/** The accounts whose last covered day ends the count before the period does, or before `asOf` while it runs. */
	heldBackBy: Array<{bankAccountId: string; coveredThrough: string}>;
	/**
	 * The accounts too far behind to hold the count back; their transactions count. When every account is, the newest of
	 * their covered days ends the count. `coveredThrough` is null for an account without data.
	 */
	outOfDate: Array<{bankAccountId: string; coveredThrough: string | null}>;
	/**
	 * The accounts whose first covered day is one of the days counted, up to `through`, or lies between them and the start
	 * of the oldest period compared with.
	 */
	newAccounts: Array<{bankAccountId: string; coveredFrom: string}>;
	/** The accounts whose first covered day is after the last day counted: they are in no figure of the period. */
	laterAccounts: Array<{bankAccountId: string; coveredFrom: string}>;
	/**
	 * The runs of days inside the period missing between an account's first covered day and its last, none after the last day the accounts all cover. With
	 * any, both sides count and nothing is compared. Days before an account's first or after an out-of-date account's last
	 * are not missing and leave an earlier period complete, even when no account covers them.
	 */
	missingDays: Array<{bankAccountId: string} & DateRange>;
};

export type Unknown<Totals> = {[Key in keyof Totals]: Totals[Key] | null};

/**
 * The period a summary, spending pace or scoped stands out answers for: the month (with a scope, the owner's month), or
 * the scope's period. Then
 * `month` is the calendar month its first day is in, `daysInMonth` its number of days, and day numbers count from its
 * first day.
 */
export type ScopedPeriod = {interval: PeriodInterval; start: string; end: string};

/**
 * An earlier period a period is compared with, its spending added up day by day. Each day of this period is
 * matched with as many days into it (in a year, the same date); a shorter one holds its last total.
 */
export type ComparedPace = {
	start: string;
	end: string;
	/** Every day of this period. */
	daily: Array<{day: number; cumulative: string}>;
	/** Its spending through the same day as this period's last counted day. */
	byThrough: string;
	/** Its spending over the whole period. */
	total: string;
};

/**
 * The single earlier periods a period is compared with besides its usual, each null unless complete and known:
 * the one before (for a custom range, the range as long just before it), and for a month or quarter the same one a year
 * earlier.
 */
export type PeriodComparisons = {previous: ComparedPace | null; lastYear: ComparedPace | null};

/**
 * `GET /bank-transactions/summary`: `through` and every total are null when the period is unknown. Its
 * baseline is the newest complete periods of its kind before it (`USUAL_PERIODS`), and for a custom range the range as
 * long just before it, when complete. Spending pace and stands out compare with the same periods.
 */
export type ScopedBankTransactionSummary = Omit<BankTransactionSummary, 'totals' | 'baseline'> &
	ScopedPeriod & {
		totals: Unknown<BankTransactionSummary['totals']>;
		/** `months` lists the usual months of a month only; `periods` the first days of the usual periods of any kind. */
		baseline: BankTransactionSummary['baseline'] & {periods: string[]};
		/** Both null when the period is unknown. */
		comparisons: PeriodComparisons;
		scope: ReportScope;
	};

/**
 * What one category's transactions add to a period's spending, day by day: only the days it has any, oldest first. A
 * day's amount is below zero when more was refunded than spent.
 */
export type SpendingPaceCategory = {
	category: BankTransactionCategoryFilterValue;
	/** Its spending this period through the last counted day; zero when its refunds undo it. */
	spending: string;
	days: Array<{day: number; spending: string}>;
};

/**
 * `GET /bank-transactions/spending-pace`, for the month `asOf` is in (with a scope, the owner's month) or the scope's
 * period: the totals are null when the period is unknown.
 */
export type ScopedSpendingPace = Omit<SpendingPace, 'spending' | 'income' | 'usual'> &
	Unknown<Pick<SpendingPace, 'spending' | 'income'>> &
	ScopedPeriod & {
		/** The first transaction of the accounts counted; null without any. */
		firstDate: string | null;
		/** Rows this period through the last covered day left out of the totals. */
		excluded: {missingBaseAmount: number};
		/** Every category with spending this period, in the order of `GET /bank-transactions/period-spending`: a day's amounts add up to that day's `spending` in `daily`. */
		categories: SpendingPaceCategory[];
		/** The days income came in, oldest first; they add up to `income`. */
		incomeDays: Array<{day: number; income: string}>;
		/** As in the summary's `baseline`: `months` for a month only, `periods` for any kind. */
		usual: (UsualPace & {periods: string[]}) | null;
		/** Both null when the period is unknown. */
		comparisons: PeriodComparisons;
		scope: ReportScope;
	};

export type ScopedBankTransactionBreakdownPeriod = Omit<BankTransactionBreakdownPeriod, 'total'> & {
	/** Null when the period is unknown. */
	total: string | null;
	/** Rows in the period left out of `total`. */
	excluded: {missingBaseAmount: number};
};

/**
 * `GET /bank-transactions/breakdown`. It has every period asked for, each ending at its last day counted, with a null
 * total when the period is unknown. One is complete once it is counted through its last day, before `asOf`, known and
 * without missing days, from the first day any of the accounts covers.
 */
export type ScopedBankTransactionBreakdown = Omit<BankTransactionBreakdown, 'periods'> & {
	periods: ScopedBankTransactionBreakdownPeriod[];
	scope: ReportScope;
};

export type ScopedBankTransactionCashFlowPeriod = Omit<BankTransactionCashFlowPeriod, 'spending' | 'income' | 'net'> &
	Unknown<Pick<BankTransactionCashFlowPeriod, 'spending' | 'income' | 'net'>> & {
		/** Rows in the period left out of the totals. */
		excluded: {missingBaseAmount: number};
	};

/**
 * `GET /bank-transactions/cash-flow`: totals on the summary's definitions. Like the breakdown, it has every period
 * asked for, each ending at its last day counted, with null totals when the period is unknown.
 */
export type ScopedBankTransactionCashFlow = Omit<BankTransactionCashFlow, 'periods'> & {
	periods: ScopedBankTransactionCashFlowPeriod[];
	scope: ReportScope;
};

/**
 * `GET /bank-transactions/period-spending`. `through` and the total are null when the period is unknown,
 * and an earlier period is compared with only when it is complete and known, as in the summary's usual months.
 */
export type ScopedPeriodSpending = Omit<PeriodSpending, 'total'> & {
	total: Unknown<ComparedSpending>;
	/** Spending rows from `start` through `through` left out of the total. */
	excluded: {missingBaseAmount: number};
	scope: ReportScope;
};

/**
 * `GET /bank-transactions/balance-trend`: the balances of the accounts counted, each period ending at its last counted
 * day. No period starts after that day, except with `afterCoveredDays=carryOn`. An account named alone has its own balances; a hidden one's are only in `accounts`, never in `total`; one whose
 * transactions were never fetched completely covers through its newest transaction or, when later, its balance's day.
 */
export type ScopedBankBalanceTrend = BankBalanceTrend & {
	/**
	 * The first and the last day, whatever period is asked for, on which every balance counted by then is known, not after
	 * the last day the accounts all cover; days between them can be unknown. Null when there is none. Without regard to
	 * exchange rates. A hidden account's days count only when it is named alone.
	 */
	knownDays: DateRange | null;
	scope: ReportScope;
};

export const CUSTOM_PERIOD_RANGE =
	'A custom range needs a last day on or after its first. Other periods take no last day.';
export const REPORT_CUSTOM_PERIOD_LENGTH = `A custom range in a report scope can cover at most ${REPORT_CUSTOM_PERIOD_MAX_DAYS} days.`;
const periodInScope = (field: string) => `The report scope already names the period, so leave out ${field}.`;

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

type PeriodFields = {interval?: unknown; period?: string; to?: string};

const takesCustomEnd = ({interval, to}: PeriodFields) => interval === 'custom' || to !== undefined;
const endsCustomPeriod = ({interval, period, to}: PeriodFields) =>
	interval === 'custom' && to !== undefined && !!period && to >= period;

function addMissingIssues(context: z.RefinementCtx, key: string, field: z.ZodType) {
	for (const {message} of field.safeParse(undefined).error?.issues ?? [])
		context.addIssue({code: 'custom', path: [key], message});
}

const periodInterval = z.enum(PERIOD_INTERVALS);

/** Reads {@link ReportScopeQuery}: a period field asks for the interval and the period, and a custom range for its end. */
const reportScopeQuerySchema = z
	.object({
		countThrough: z.enum(REPORT_COUNT_THROUGH),
		bankAccountIds: z.array(z.uuidv4()).optional(),
		interval: periodInterval.optional(),
		period: calendarDate().optional(),
		to: calendarDate().optional(),
	})
	.superRefine((scope, context) => {
		const {interval, period, to} = scope;
		if (interval === undefined && period === undefined && to === undefined) return;
		if (interval === undefined) addMissingIssues(context, 'interval', periodInterval);
		if (period === undefined) addMissingIssues(context, 'period', calendarDate());
		if (takesCustomEnd(scope) && !endsCustomPeriod(scope))
			context.addIssue({code: 'custom', path: ['to'], message: CUSTOM_PERIOD_RANGE});
		if (to !== undefined && period !== undefined && daysBetween(period, to) >= REPORT_CUSTOM_PERIOD_MAX_DAYS)
			context.addIssue({code: 'custom', path: ['to'], message: REPORT_CUSTOM_PERIOD_LENGTH});
	}) satisfies z.ZodType<ReportScopeQuery>;

const scopeField = {scope: reportScopeQuerySchema.optional()};

/** Reads {@link Scopable}`<Query>`. */
export const scopable = <Shape extends z.ZodRawShape>(query: z.ZodObject<Shape>) => query.extend(scopeField);

/** What a list takes for its scope, beside its own filters. */
export type ListScopeQuery = {
	scope?: ReportScopeQuery;
	/** The client's local date; required with a scope. */
	asOf?: string;
};

/** Reads {@link ListScopeQuery} beside a list's own query; `asOf` only with a scope. */
export const listScopeQuerySchema = z
	.object({...scopeField, asOf: z.unknown().optional()})
	.transform(({scope, asOf}, context): ListScopeQuery => {
		if (scope === undefined) return {};
		const day = calendarDate().safeParse(asOf);
		if (day.success) return {scope, asOf: day.data};
		for (const {message} of day.error.issues) context.addIssue({code: 'custom', path: ['asOf'], message});
		return z.NEVER;
	});

/** Reads {@link PeriodScopable}`<Query, Keys>`: `keys` are refused beside a scope period and required without one. */
export function periodScopable<Query, Key extends keyof Query & string>(
	query: z.ZodObject,
	keys: readonly Key[],
): z.ZodType<PeriodScopable<Query, Key>> {
	const shape: Record<string, z.ZodType> = query.shape;
	const fields = keys.map((key) => {
		const field = shape[key];
		if (!field) throw new Error(`The query has no field ${key}.`);
		return {key, field};
	});
	const optional = Object.fromEntries(fields.map(({key, field}) => [key, field.optional()]));
	return query.extend({...optional, ...scopeField}).superRefine((value: Record<string, unknown>, context) => {
		const scoped = (value.scope as ReportScopeQuery | undefined)?.interval !== undefined;
		for (const {key, field} of fields) {
			const present = value[key] !== undefined;
			if (scoped && present) context.addIssue({code: 'custom', path: [key], message: periodInScope(key)});
			if (!scoped && !present) addMissingIssues(context, key, field);
		}
	}) as unknown as z.ZodType<PeriodScopable<Query, Key>>;
}

/** A custom range needs an end on or after its first day; other periods take none. A scope period replaces the rule. */
export const withCustomPeriodEnd = <Query extends PeriodFields & {scope?: ReportScopeQuery}>(query: z.ZodType<Query>) =>
	query.superRefine((value, context) => {
		if (value.scope?.interval === undefined && takesCustomEnd(value) && !endsCustomPeriod(value))
			context.addIssue({code: 'custom', path: ['to'], message: CUSTOM_PERIOD_RANGE});
	});

const PERIOD_KEYS = ['interval', 'period', 'to'] as const satisfies readonly (keyof ReportPeriodQuery)[];
const RANGE_KEYS = ['from', 'to'] as const;

/** The fields of a report read for one period, {@link ReportPeriodQuery} plus `asOf`. */
export const reportPeriodQueryObject = z.object({
	interval: periodInterval,
	period: calendarDate(),
	to: calendarDate().optional(),
	asOf: calendarDate(),
});

/** Reads a period read's query with a scope. */
export const periodScopableReportQuery = <Query extends ReportPeriodQuery>(query: z.ZodObject) =>
	withCustomPeriodEnd(periodScopable<Query, keyof ReportPeriodQuery>(query, PERIOD_KEYS));

export const homeReadQuerySchema = z.object({asOf: calendarDate()}) satisfies z.ZodType<HomeReadQuery>;
export const scopableHomeReadQuerySchema = scopable(homeReadQuerySchema) satisfies z.ZodType<Scopable<HomeReadQuery>>;

export const bankTransactionSummaryQuerySchema = z.object({
	month: yearMonth(),
	asOf: calendarDate(),
}) satisfies z.ZodType<BankTransactionSummaryQuery>;
export const scopableSummaryQuerySchema = periodScopable<BankTransactionSummaryQuery, 'month'>(
	bankTransactionSummaryQuerySchema,
	['month'],
) satisfies z.ZodType<PeriodScopable<BankTransactionSummaryQuery, 'month'>>;

const periodRangeFields = {from: calendarDate(), to: calendarDate(), asOf: calendarDate()};

export const bankTransactionCashFlowQuerySchema = z.object({
	interval: z.enum(CASH_FLOW_INTERVALS),
	...periodRangeFields,
}) satisfies z.ZodType<BankTransactionCashFlowQuery>;
export const scopableCashFlowQuerySchema = periodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>(
	bankTransactionCashFlowQuerySchema,
	RANGE_KEYS,
) satisfies z.ZodType<PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>>;

const bankBalanceTrendQuerySchema = z.object({
	interval: z.enum(BALANCE_TREND_INTERVALS),
	...periodRangeFields,
	afterCoveredDays: z.literal('carryOn').optional(),
}) satisfies z.ZodType<BankBalanceTrendQuery>;
export const scopableBalanceTrendQuerySchema = periodScopable<BankBalanceTrendQuery, 'from' | 'to'>(
	bankBalanceTrendQuerySchema,
	RANGE_KEYS,
) satisfies z.ZodType<PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>>;

export const bankTransactionBreakdownQuerySchema = z.object({
	interval: z.enum(CASH_FLOW_INTERVALS),
	by: z.enum(BREAKDOWN_DIMENSIONS),
	...periodRangeFields,
}) satisfies z.ZodType<BankTransactionBreakdownQuery>;
export const scopableBreakdownQuerySchema = periodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>(
	bankTransactionBreakdownQuerySchema,
	RANGE_KEYS,
) satisfies z.ZodType<PeriodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>>;

export const scopablePeriodSpendingQuerySchema = periodScopableReportQuery<PeriodSpendingQuery>(
	reportPeriodQueryObject,
) satisfies z.ZodType<PeriodScopable<PeriodSpendingQuery, keyof ReportPeriodQuery>>;

/** Why a report with a scope answered 400: the scope names a hidden account. An account that isn't the owner's is a 404 `bank_account_not_found`. */
export type ReportErrorCode = 'hidden_account_in_report';

export const REPORT_ERROR_MESSAGES: Record<ReportErrorCode, string> = {
	hidden_account_in_report: "A hidden account can't be in a report. Turn off Hide from lists and totals first.",
};
