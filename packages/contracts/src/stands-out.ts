import type {BankTransactionCategory} from './categories.js';
import type {BreakdownInterval} from './dashboard.js';
import type {RecurringPriceChange, RecurringSeries} from './recurring.js';
import type {BankTransaction} from './transactions.js';

export const ONE_OFF_PURCHASES_DEFAULT_LIMIT = 3;
export const ONE_OFF_PURCHASES_MAX_LIMIT = 50;

/** `GET /bank-transactions/one-off-purchases` query. */
export type OneOffPurchasesQuery = {
	interval: BreakdownInterval;
	/** Any day in the period. */
	period: string;
	/** The client's local date; a running period counts through this day. */
	asOf: string;
	limit?: number;
};

/**
 * `GET /bank-transactions/one-off-purchases`: a month's or year's one-off purchases, biggest first. One is in no
 * recurring series and among the biggest 5% of the owner's own purchases over the 12 months up to `through`; while
 * those months hold too few purchases to tell, the period's biggest are listed.
 */
export type OneOffPurchases = {
	/** The reporting currency; null while there is none or its amounts are being converted, and `purchases` is empty. */
	baseCurrency: string | null;
	interval: BreakdownInterval;
	start: string;
	end: string;
	/** The last day counted: `end`, or `asOf` while the period is running. */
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

export type StandsOutSeries = Pick<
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

export type StandsOutItem =
	| CategoryStandsOut
	| {kind: 'PRICE_RISE'; series: StandsOutSeries; priceChange: RecurringPriceChange}
	/** `firstDate`: the series' first payment. */
	| {kind: 'NEW_SERIES'; series: StandsOutSeries; firstDate: string}
	| {kind: 'ONE_OFF'; transaction: BankTransaction};

/** The most lines `GET /bank-transactions/stands-out` returns. */
export const STANDS_OUT_LIMIT = 4;

/** `GET /bank-transactions/stands-out` (query: `HomeReadQuery`): what is unusual for the owner this month, in the order to show it. */
export type StandsOut = {
	/** The reporting currency; null while there is none or its amounts are being converted, and `items` is empty. */
	baseCurrency: string | null;
	/** `YYYY-MM` of `asOf`. */
	month: string;
	items: StandsOutItem[];
};
