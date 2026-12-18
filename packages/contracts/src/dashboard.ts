import type {BankTransactionCategory, BankTransactionCategoryFilterValue} from './categories.js';

/**
 * Weeks start on Monday. Without a report scope a month is a calendar month; with one it starts on the owner's
 * `monthStartDay`. Quarters and years are made of those months, a year starting with January's.
 */
export const CASH_FLOW_INTERVALS = ['week', 'month', 'quarter', 'year'] as const;
export type CashFlowInterval = (typeof CASH_FLOW_INTERVALS)[number];
/** The balance trend also reads day ends, over a short range. */
export const BALANCE_TREND_INTERVALS = ['day', ...CASH_FLOW_INTERVALS] as const;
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

/** `GET /bank-transactions/summary`. Money fields are decimal strings with two places in the owner's base currency. */
export type BankTransactionSummary = {
	month: string;
	/**
	 * The last day counted: the month's last, or the last covered day when the month's data stops before it. Null when no
	 * data reaches the month, which leaves every total at zero and nothing compared.
	 */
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
export const PERIOD_COVERAGES = ['whole', 'part', 'none'] as const;
export type PeriodCoverage = (typeof PERIOD_COVERAGES)[number];

export type BankTransactionCashFlowPeriod = {
	/** First day of the period: the first day of its week, month, quarter or year. */
	start: string;
	/** Last day counted: the period's last day, or `to` when the period is still running. */
	end: string;
	/** False when the period is cut at `to` or starts before the first booked transaction. */
	complete: boolean;
	/** Over the whole calendar period, so one still running is at most `part` until its last day. */
	covered: PeriodCoverage;
	spending: string;
	income: string;
	net: string;
};

/** `GET /bank-transactions/cash-flow`: totals per week, month or year on the summary's definitions, oldest first. */
export type BankTransactionCashFlow = {
	baseCurrency: string | null;
	interval: CashFlowInterval;
	/** Every period from the first booked transaction (or `from`) through `to`, including empty ones. */
	periods: BankTransactionCashFlowPeriod[];
};

export type BankBalanceTrendPeriod = {
	/** First day of the period: the day itself, or the first day of its week, month, quarter or year. */
	start: string;
	/** The day the balances are for: the period's last day, or `to` while it is still running. */
	end: string;
	/** False while the period is still running. */
	complete: boolean;
	/**
	 * Sum of the shown accounts' balances; null when one with history by then has no exchange rate, or when only hidden
	 * accounts have history by then. Hidden accounts count in no total.
	 */
	total: string | null;
	/**
	 * How many shown accounts are missing from `total` because their history starts later, with a balance that isn't
	 * zero. A change between two periods is real only when both have the same number.
	 */
	unknownBalances: number;
	/**
	 * Every connected account, hidden ones too. `balance` is in the reporting currency, null before the account's history
	 * starts or without a rate. `ownBalance` is in the account's own `currency`, null only before its history starts.
	 */
	accounts: Array<{id: string; balance: string | null; ownBalance: string | null}>;
};

/** `GET /bank-transactions/balance-trend`: combined balance at the end of each period, oldest first. */
export type BankBalanceTrend = {
	baseCurrency: string | null;
	interval: BalanceTrendInterval;
	/** Every period from the first one any connected account covers through `to`. */
	periods: BankBalanceTrendPeriod[];
};

export const BREAKDOWN_INTERVALS = CASH_FLOW_INTERVALS;
export type BreakdownInterval = CashFlowInterval;
/** The periods a compared report reads: a week, month, quarter or year, or a custom range of days. */
export const PERIOD_INTERVALS = [...CASH_FLOW_INTERVALS, 'custom'] as const;
export type PeriodInterval = (typeof PERIOD_INTERVALS)[number];
/**
 * `category`: spending (net of refunds) by category; `source`: income by merchant, or by name without one; `allCategories`: every transaction
 * by its category in either direction, as the list's category filter matches them.
 */
export const BREAKDOWN_DIMENSIONS = ['category', 'source', 'allCategories'] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

/** `GET /bank-transactions/breakdown` query. */
export type BankTransactionBreakdownQuery = {
	interval: BreakdownInterval;
	by: BreakdownDimension;
	/** Any day in the first period; the period starts on the first day of its week, month, quarter or year. */
	from: string;
	/** The last day to count, on or before `asOf`. */
	to: string;
	/** The client's local date. A period is complete only once it has ended before this day. */
	asOf: string;
};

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
	/** Sources only: the latest income's category, the icon shown without a logo. */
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
	/** Last day counted: the period's last day, or `to` when the period is still running. */
	end: string;
	/** False when the period is cut at `to` or starts before the first booked transaction. */
	complete: boolean;
	/** The period's spending or income, equal to cash flow's for the same period; under `allCategories`, its parts' net. */
	total: string;
	/** Largest first; parts that net to zero are left out, except under `allCategories`, which keeps every row. */
	parts: BankTransactionBreakdownPart[];
};

/** `GET /bank-transactions/breakdown`: spending by category or income by source per month or year, oldest first. */
export type BankTransactionBreakdown = {
	baseCurrency: string | null;
	interval: BreakdownInterval;
	by: BreakdownDimension;
	/** Every period from the first booked transaction (or `from`) through `to`, including empty ones. */
	periods: BankTransactionBreakdownPeriod[];
};

/**
 * What a period's spending can be compared with: the usual period, the one before it, or a month's or quarter's year
 * before. A custom range is compared only with the one before, a range as long ending the day before it.
 */
export const SPENDING_COMPARISONS = ['usual', 'previous', 'lastYear'] as const;
export type SpendingComparison = (typeof SPENDING_COMPARISONS)[number];

/** `GET /bank-transactions/period-spending` query. */
export type PeriodSpendingQuery = {
	interval: PeriodInterval;
	/** Any day in the period; the first day of a custom range. */
	period: string;
	/** The last day of a custom range, on or after `period`; only with `custom`. */
	to?: string;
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
 * `GET /bank-transactions/period-spending`: a period's spending by category, against earlier periods. Only complete
 * periods are compared with: ones the owner's data covers from the first day to the last.
 */
export type PeriodSpending = {
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	interval: PeriodInterval;
	start: string;
	end: string;
	/** The last day counted: the period's last covered day up to `asOf`. Null with none in the period. */
	through: string | null;
	/** The owner's first transaction; null without any. */
	firstDate: string | null;
	/** The last day up to `asOf` that their data covers, also after `end`; null with none. */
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
/** The usual pace is left out while fewer complete months than this exist. */
export const MIN_USUAL_PACE_MONTHS = 2;
/** How many complete periods before it a period's usual spending averages, at most. */
export const USUAL_PERIODS = {week: 6, month: USUAL_PACE_MONTHS, quarter: 4, year: 3} as const satisfies Record<
	CashFlowInterval,
	number
>;
/** A period's usual spending is left out while fewer complete periods than this exist. */
export const MIN_USUAL_PERIODS = MIN_USUAL_PACE_MONTHS;

/**
 * The usual pace: the average of the complete months before this one (the newest `USUAL_PACE_MONTHS` at most), each
 * month's spending added up day by day. A shorter month holds its last day's total to the end of this one. With a
 * scope, a month from the first covered day through the last is complete unless one account's own data misses days of
 * it, and a month with neither a covered day nor a transaction stays out.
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
 * `GET /bank-transactions/spending-pace`: this month's spending, added up day by day through the last covered day,
 * against the usual pace. Money fields are decimal strings with two places in the reporting currency, counted by the
 * same rule as every other total.
 */
export type SpendingPace = {
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	/** `YYYY-MM` of `asOf`; with a report scope, of the first day of the owner's month `asOf` is in. */
	month: string;
	daysInMonth: number;
	/**
	 * The newest day the owner's data covers, never after `asOf`: across their accounts, the day each account's
	 * transactions were last fetched completely and the end date of the newest import. Null without any.
	 */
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
	/** Null while fewer than `MIN_USUAL_PACE_MONTHS` complete months exist. */
	usual: UsualPace | null;
};

/** A run of days, both included (`YYYY-MM-DD`). */
export type DateRange = {from: string; to: string};

/** Where an account's data comes from: its bank's sync, or statement files. */
export type DataCoverageSource = 'sync' | 'file';

export type DataCoverageAccount = {
	bankAccountId: string;
	source: DataCoverageSource;
	/** The newest day the account's data covers, not after `asOf`; null when nothing covers it yet. */
	coveredThrough: string | null;
	/** The days of the window the account's data covers, oldest first, apart and not touching. */
	ranges: DateRange[];
};

/** The days `GET /bank-connections/coverage` covers: the 30 days ending on `asOf`. */
export const DATA_COVERAGE_DAYS = 30;

/**
 * `GET /bank-connections/coverage`: which of the last `DATA_COVERAGE_DAYS` days each account's data covers: from its
 * first transaction through its last covered day, the newer of its last complete transaction fetch and its newest
 * import, without the gaps something recorded (between imported statements, before a reconnect).
 */
export type DataCoverage = {
	/** The window, both days included. */
	from: string;
	to: string;
	/** As in `SpendingPace`: the newest of the accounts' `coveredThrough`. */
	lastCoveredDay: string | null;
	accounts: DataCoverageAccount[];
};

/**
 * How far a scoped report counts. `commonCoveredDay`: through the earliest of its accounts' last covered days, leaving
 * aside an account more than `MAX_DAYS_BEHIND` days behind `asOf` or without data.
 */
export const REPORT_COUNT_THROUGH = ['commonCoveredDay'] as const;
export type ReportCountThrough = (typeof REPORT_COUNT_THROUGH)[number];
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

/** What a report covers, sent as `scope[...]` query parameters. Without it a report answers for every account. */
export type ReportScopeQuery = {
	countThrough: ReportCountThrough;
	/**
	 * The accounts to count; left out, every shown one. An empty selection is refused (400), so a client with nothing
	 * selected sends it empty (`scope[bankAccountIds]=`) rather than leaving it out. A hidden account is refused (400),
	 * and one that is not the owner's answers 404.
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

/** What a scoped report counted: the transactions of `bankAccountIds` dated `from` through `through`, whether or not a day among them is covered. */
export type ReportScope = {
	bankAccountIds: string[];
	/** The first day asked for; null when the request named none. */
	from: string | null;
	/**
	 * The last day counted: the period's own last, or the last day the accounts all cover when that is earlier. Null when
	 * the period starts after that day. A total is null then, and also for a period with neither a covered day nor a
	 * transaction of any kind in the scoped list: unknown, not zero. Such a period is in no usual figure either.
	 */
	through: string | null;
	/** The accounts whose last covered day ends the count before the period does, or before `asOf` while it runs. */
	heldBackBy: Array<{bankAccountId: string; coveredThrough: string}>;
	/**
	 * The accounts too far behind to hold the count back; their transactions count. When every account is, the newest of
	 * their covered days ends the count. `coveredThrough` is null for an account without data.
	 */
	outOfDate: Array<{bankAccountId: string; coveredThrough: string | null}>;
	/** The accounts whose first covered day is in the period, or between it and the start of the oldest one compared with. */
	newAccounts: Array<{bankAccountId: string; coveredFrom: string}>;
	/**
	 * The runs of days inside the period missing between an account's first covered day and its last, none after the last day the accounts all cover. With
	 * any, both sides count and nothing is compared. Days before an account's first or after an out-of-date account's last
	 * are not missing and leave an earlier period complete, even when no account covers them.
	 */
	missingDays: Array<{bankAccountId: string} & DateRange>;
};

export type Unknown<Totals> = {[Key in keyof Totals]: Totals[Key] | null};

/**
 * The period a scoped summary, spending pace or stands out answers for: the owner's month, or the scope's period. Then
 * `month` is the calendar month its first day is in, `daysInMonth` its number of days, and day numbers count from its
 * first day.
 */
export type ScopedPeriod = {interval: PeriodInterval; start: string; end: string};

/**
 * An earlier period a scoped period is compared with, its spending added up day by day. Each day of this period is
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
 * The single earlier periods a scoped period is compared with besides its usual, each null unless complete and known:
 * the one before (for a custom range, the range as long just before it), and for a month or quarter the same one a year
 * earlier.
 */
export type PeriodComparisons = {previous: ComparedPace | null; lastYear: ComparedPace | null};

/**
 * `GET /bank-transactions/summary` with a scope: `through` and every total are null when the period is unknown. Its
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
 * `GET /bank-transactions/spending-pace` with a scope, for the owner's month `asOf` is in or the scope's period:
 * `lastCoveredDay` is the last day its accounts all cover, and the
 * totals are null when that day is before this month.
 */
export type ScopedSpendingPace = Omit<SpendingPace, 'spending' | 'income' | 'usual'> &
	Unknown<Pick<SpendingPace, 'spending' | 'income'>> &
	ScopedPeriod & {
		/** Rows this period through the last covered day left out of the totals. */
		excluded: {missingBaseAmount: number};
		/** As in the scoped summary's `baseline`: `months` for a month only, `periods` for any kind. */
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
 * `GET /bank-transactions/breakdown` with a scope. It has every period asked for, each ending at its last day counted,
 * and one is complete once it is over, counted to its last day, known and without missing days, from the first day any of
 * the accounts covers.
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
 * `GET /bank-transactions/cash-flow` with a scope. Like the scoped breakdown, it has every period asked for, each ending
 * at its last day counted, with null totals when the period is unknown.
 */
export type ScopedBankTransactionCashFlow = Omit<BankTransactionCashFlow, 'periods'> & {
	periods: ScopedBankTransactionCashFlowPeriod[];
	scope: ReportScope;
};

/**
 * `GET /bank-transactions/period-spending` with a scope. `through` and the total are null when the period is unknown,
 * and an earlier period is compared with only when it is complete and known, as in the summary's usual months.
 */
export type ScopedPeriodSpending = Omit<PeriodSpending, 'total'> & {
	total: Unknown<ComparedSpending>;
	/** Spending rows from `start` through `through` left out of the total. */
	excluded: {missingBaseAmount: number};
	scope: ReportScope;
};

/**
 * `GET /bank-transactions/balance-trend` with a scope: the balances of its accounts, each period ending at its last
 * counted day. No period starts after that day.
 */
export type ScopedBankBalanceTrend = BankBalanceTrend & {scope: ReportScope};
