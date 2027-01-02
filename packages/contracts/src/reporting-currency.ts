import {z} from 'zod';

import {ECB_CURRENCIES} from './ecb-currencies.js';
import {FRANKFURTER_CURRENCIES} from './frankfurter-currencies.js';

/**
 * The currencies an owner can choose for totals: EUR plus every currency with current daily rates, from the ECB or from
 * Frankfurter. Codes only; names come from the client's locale.
 */
export const REPORTING_CURRENCIES: readonly string[] = [
	...new Set([
		'EUR',
		...Object.keys(ECB_CURRENCIES).filter((code) => ECB_CURRENCIES[code] === null),
		...FRANKFURTER_CURRENCIES,
	]),
].sort();

/** `GET /reporting-currency` and `PUT /reporting-currency`: the currency Wisp adds amounts up in. */
export type ReportingCurrency = {
	/** Null until one is chosen, or picked automatically while every account holds the same currency. */
	currency: string | null;
	/** The owner chose this currency; Wisp asks again only once it is `currencyUnavailable`. */
	confirmed: boolean;
	/**
	 * The owner is asked to choose: their accounts are in several currencies and none is chosen yet, or
	 * `currencyUnavailable`.
	 */
	setupRequired: boolean;
	/**
	 * Wisp can't convert amounts into `currency` (it isn't in {@link REPORTING_CURRENCIES}) and an account holds
	 * another currency. Totals stay in it until the owner chooses another; it is left out of `options`.
	 */
	currencyUnavailable: boolean;
	/**
	 * The currency of most recent transactions, offered while no currency is set or it is unavailable; null on a tie or
	 * no history.
	 */
	suggestion: string | null;
	/** Currencies of the owner's active accounts, in code order. */
	connectedCurrencies: string[];
	/** What the owner may choose: their accounts' currencies first, then the rest in code order. */
	options: string[];
	/**
	 * Amounts are being converted into `currency`. Until this is false, every combined money figure is unavailable and
	 * its response carries `baseCurrency: null`; amounts in each account's own currency stay as they are.
	 */
	recalculating: boolean;
	/**
	 * The currency the owner closed the note "Totals are in …" for, on any device; choosing a currency closes it too.
	 * The note stays away while this is `currency`. Null again once the currency changes by itself.
	 */
	noteClosedFor: string | null;
};

/** `PUT /reporting-currency`. */
export type ReportingCurrencyUpdateRequest = {
	/** One of {@link REPORTING_CURRENCIES}; the current one confirms it. Anything else is a 400. */
	currency: string;
};

/** `PUT /reporting-currency/closed-note`, answered with a 204. */
export type CurrencyNoteCloseRequest = {
	/** The currency the closed note named. When it is no longer the owner's, nothing changes. */
	currency: string;
};

const CURRENCY_CODE_RULE = 'Must be a three-letter currency code.';

const currencyCode = () => z.string({error: CURRENCY_CODE_RULE}).regex(/^[A-Z]{3}$/, CURRENCY_CODE_RULE);

export const reportingCurrencyUpdateRequestSchema = z.object({
	currency: currencyCode(),
}) satisfies z.ZodType<ReportingCurrencyUpdateRequest>;

export const currencyNoteCloseRequestSchema = z.object({
	currency: currencyCode(),
}) satisfies z.ZodType<CurrencyNoteCloseRequest>;

/** Why choosing a main currency answered 400: Wisp has no exchange rates for it. */
export type ReportingCurrencyErrorCode = 'currency_unsupported';

export const REPORTING_CURRENCY_ERROR_MESSAGES: Record<ReportingCurrencyErrorCode, string> = {
	currency_unsupported: "Can't convert amounts into this currency.",
};
