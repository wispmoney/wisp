import type {BankTransactionCategory} from './categories.js';
import {z} from 'zod';

import {
	type PeriodInterval,
	type PeriodScopable,
	type ReportPeriodQuery,
	type ReportScope,
	type ScopedPeriod,
	periodScopableReportQuery,
	reportPeriodQueryObject,
} from './dashboard.js';
import {queryNumber} from './query.js';
import type {RecurringPriceChange, RecurringSeriesLine} from './recurring.js';
import type {BankTransaction} from './transactions.js';

export const ONE_OFF_PURCHASES_DEFAULT_LIMIT = 3;
export const ONE_OFF_PURCHASES_MAX_LIMIT = 50;

/** `GET /bank-transactions/one-off-purchases` query. */
export type OneOffPurchasesQuery = {
	interval: PeriodInterval;
	/** Any day in the period; the first day of a custom range. */
	period: string;
	/** The last day of a custom range, on or after `period`; only with `custom`. */
	to?: string;
	/** The client's local date; a running period counts through this day. */
	asOf: string;
	limit?: number;
};

/**
 * The part of `ScopedOneOffPurchases` without its scope: a period's one-off purchases, biggest first. One is in no
 * recurring series and is among the biggest 5% of the owner's own purchases over the 12 months up to `through`; while
 * those months hold too few purchases to tell, the period's biggest are listed.
 */
export type OneOffPurchases = {
	/** The reporting currency; null while there is none or its amounts are being converted, and `purchases` is empty. */
	baseCurrency: string | null;
	interval: PeriodInterval;
	start: string;
	end: string;
	/** The last day counted (`ReportScope.through`). */
	through: string;
	purchases: BankTransaction[];
};

/** A category whose spending this month is far from the owner's same days in their earlier complete months. */
export type CategoryStandsOut = {
	kind: 'CATEGORY_ABOVE' | 'CATEGORY_BELOW';
	category: BankTransactionCategory;
	/** This month's spending up to and including `through`, recurring payments left out. */
	spending: string;
	/** The earlier months' average up to the same day of the month. */
	usual: string;
	/** The last day compared; before `asOf` when the owner's data ends sooner. */
	through: string;
};

export type StandsOutItem =
	| CategoryStandsOut
	/** `amount`: the new price, which a one-off charge since then leaves as it was. */
	| {kind: 'PRICE_RISE'; series: RecurringSeriesLine; priceChange: RecurringPriceChange; amount: string}
	/** `firstDate`: the series' first payment. */
	| {kind: 'NEW_SERIES'; series: RecurringSeriesLine; firstDate: string}
	| {kind: 'ONE_OFF'; transaction: BankTransaction};

/** The most lines `GET /bank-transactions/stands-out` returns. */
export const STANDS_OUT_LIMIT = 4;

/** The part of `ScopedStandsOut` without its scope: what is unusual for the owner this month, in the order to show it. */
export type StandsOut = {
	/** The reporting currency; null while there is none or its amounts are being converted, and `items` is empty. */
	baseCurrency: string | null;
	/** `YYYY-MM` of `asOf`. */
	month: string;
	items: StandsOutItem[];
};

/**
 * `GET /bank-transactions/one-off-purchases`: the purchases of the accounts counted through the last counted day, none
 * when the period is unknown.
 */
export type ScopedOneOffPurchases = Omit<OneOffPurchases, 'through'> & {
	/** Null when the period is unknown. */
	through: string | null;
	scope: ReportScope;
};

/**
 * `GET /bank-transactions/stands-out` (query: `HomeReadQuery`), for the month `asOf` is in (with a scope, the owner's
 * month) or the scope's period: the spending of the scope's accounts (without a scope, every shown account) through the
 * last counted day, against the spending pace's usual periods, and the recurring payments whose latest payment came
 * from one of them.
 */
export type ScopedStandsOut = StandsOut & ScopedPeriod & {scope: ReportScope};

const oneOffPurchasesQueryObject = reportPeriodQueryObject.extend({
	limit: queryNumber(z.int().min(1).max(ONE_OFF_PURCHASES_MAX_LIMIT)).optional(),
});
export const scopableOneOffPurchasesQuerySchema = periodScopableReportQuery<OneOffPurchasesQuery>(
	oneOffPurchasesQueryObject,
) satisfies z.ZodType<PeriodScopable<OneOffPurchasesQuery, keyof ReportPeriodQuery>>;
