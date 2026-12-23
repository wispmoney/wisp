import {z} from 'zod';

import {BANK_TRANSACTION_CATEGORIES} from './categories.js';
import {BANK_CONNECTION_STATUSES, BANK_SYNC_STATUSES} from './connections.js';
import {characterText, nullAsMissing} from './request-fields.js';
import {TAG_COLORS, TAG_NAME_MAX_LENGTH} from './tags.js';
import {
	BANK_TRANSACTION_CATEGORIZATION_SOURCES,
	BANK_TRANSACTION_CATEGORIZATION_STATUSES,
	BANK_TRANSACTION_MAX_TAGS,
	BANK_TRANSACTION_NOTE_MAX_LENGTH,
	BANK_TRANSACTION_TYPES,
} from './transactions.js';

const AMOUNT = /^-?\d{1,12}(\.\d{1,8})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const RATE = /^\d{1,12}(\.\d{1,18})?$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const ISO_8601 =
	/^([+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?|W([0-4]\d|5[0-3])(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))([T\s]((([01]\d|2[0-3])((:?)[0-5]\d)?|24:?00)([.,]\d+(?!:))?)?(\17[0-5]\d([.,]\d+)?)?([zZ]|([+-])([01]\d|2[0-3]):?([0-5]\d)?)?)?)?$/;

function isIsoDateTime(value: string): boolean {
	if (!ISO_8601.test(value)) return false;
	const ordinal = value.match(/^(\d{4})-?(\d{3})([ T]{1}\.*|$)/);
	if (ordinal) {
		const year = Number(ordinal[1]);
		const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
		return Number(ordinal[2]) <= (leap ? 366 : 365);
	}
	const [, year, month, day] = value.match(/(\d{4})-?(\d{0,2})-?(\d*)/)!.map(Number);
	if (!month || !day) return true;
	const date = new Date(`${year}-${`0${month}`.slice(-2)}-${`0${day}`.slice(-2)}`);
	return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
}

const pattern = (regex: RegExp) => nullAsMissing(z.string().regex(regex));
const optionalText = (max: number) => nullAsMissing(characterText(0, max));
const isoDateTime = () => z.string().refine(isIsoDateTime, 'Must be an ISO 8601 date.');

const testTagInputSchema = z.object({name: characterText(0, TAG_NAME_MAX_LENGTH), color: z.enum(TAG_COLORS)});
/** A tag on a row, created for the caller by name in this colour. */
export type TestTagInput = z.output<typeof testTagInputSchema>;

const testMerchantInputSchema = z.object({
	brand: characterText(0, 120),
	/** Base64 image bytes of the brand's logo, replacing any image an earlier call stored for the brand. */
	logo: nullAsMissing(
		characterText(0, 1_000_000).refine(
			(logo) => logo === '' || (logo.length % 4 === 0 && BASE64.test(logo)),
			'Must be base64.',
		),
	),
});
/** A payee identified as a business. Rows naming the same brand share its logo. */
export type TestMerchantInput = z.output<typeof testMerchantInputSchema>;

export const testBankTransactionInputSchema = z
	.object({
		amount: z.string().regex(AMOUNT),
		/**
		 * `YYYY-MM-DD`; null for a row the bank has not booked, which then needs a `transactionDate` or a `valueDate`. As in
		 * a bank fetch, the stored row takes the transaction date as its booking date.
		 */
		bookingDate: z.string().regex(DATE).nullable(),
		/** `YYYY-MM-DD`, the day the payment happened when the bank reports one apart from the booking date. */
		transactionDate: pattern(DATE),
		/** `YYYY-MM-DD`, the day the bank counts the amount from; the booking date when left out. */
		valueDate: pattern(DATE),
		/** A pending row; booked when left out. Statement files hold booked rows only. */
		pending: nullAsMissing(z.boolean()),
		/** The row's currency; the account's when left out. */
		currency: pattern(CURRENCY),
		/** The amount the payer instructed, in `instructedCurrency`, as banks report for a payment in another currency. */
		instructedAmount: pattern(AMOUNT),
		instructedCurrency: pattern(CURRENCY),
		/** The bank's exchange rate for a payment in another currency, as units of `exchangeRateUnitCurrency`. */
		exchangeRate: pattern(RATE),
		exchangeRateUnitCurrency: pattern(CURRENCY),
		/** The kind of rate the bank reports, such as `SPOT`. */
		exchangeRateType: optionalText(16),
		description: optionalText(500),
		counterpartyName: optionalText(255),
		counterpartyIban: optionalText(34),
		/** The bank's reference for the booking, which statement file import matches on. */
		entryReference: optionalText(255),
		/** `OTHER` when left out; otherwise sent as the bank's transaction code. */
		transactionType: nullAsMissing(z.enum(BANK_TRANSACTION_TYPES)),
		merchantCategoryCode: pattern(/^\d{4}$/),
		/** The bank's own classification of the payment, such as `Card payment`. */
		bankTransactionDescription: optionalText(255),
		/** The account balance the bank reports after the payment. */
		balanceAfterAmount: pattern(AMOUNT),
		balanceAfterCurrency: pattern(CURRENCY),
		/** The payment reference the payer gave, under its scheme such as `RF`. */
		referenceNumber: optionalText(255),
		referenceNumberScheme: optionalText(32),
		category: z.enum(BANK_TRANSACTION_CATEGORIES).nullish(),
		categoryStatus: nullAsMissing(z.enum(BANK_TRANSACTION_CATEGORIZATION_STATUSES)),
		/** `MANUAL` sets `category` as the owner would; other sources store the categorization job's result. */
		categorySource: z.enum(BANK_TRANSACTION_CATEGORIZATION_SOURCES).nullish(),
		categorySuggestions: nullAsMissing(z.array(z.enum(BANK_TRANSACTION_CATEGORIES)).max(3)),
		/** `YYYY-MM-DD`: the row is past the owner's AI allowance and waits to be categorized from this day. */
		categoryWaitingUntil: pattern(DATE),
		note: optionalText(BANK_TRANSACTION_NOTE_MAX_LENGTH),
		leftOutOfTotals: nullAsMissing(z.boolean()),
		/** Tags on the row, created for the caller by name; rows that name the same tag share it. */
		tags: nullAsMissing(z.array(testTagInputSchema).max(BANK_TRANSACTION_MAX_TAGS)),
		/** The payee as merchant identification would name it. */
		merchant: nullAsMissing(testMerchantInputSchema),
	})
	.refine(({bookingDate, transactionDate, valueDate}) => bookingDate !== null || !!transactionDate || !!valueDate, {
		message: 'A row without a booking date needs a transactionDate or a valueDate.',
		path: ['bookingDate'],
	});
/**
 * One transaction of a {@link TestBankAccountInput}. The amount is signed: negative is money out. Category fields left
 * out keep a new row's state: no category, waiting to be categorized.
 */
export type TestBankTransactionInput = z.output<typeof testBankTransactionInputSchema>;

export const testBankAccountInputSchema = z.object({
	name: optionalText(255),
	/** The bank's own description of the account, such as `Joint savings`. */
	details: optionalText(255),
	currency: pattern(CURRENCY),
	/** The ISO 20022 account type the bank reports, such as `CACC` or `SVGS`. */
	cashAccountType: pattern(/^[A-Z]{4}$/),
	/**
	 * `YYYY-MM-DD`: the days a complete bank fetch covered for the account, which make the days between final for file
	 * import. Both or neither; the fetch's last day is `syncCoveredThrough`.
	 */
	syncCoveredFrom: pattern(DATE),
	syncCoveredThrough: pattern(DATE),
	/**
	 * `YYYY-MM-DD`: the last day bank sync has fetched transactions for, or a statement file's last day; the days from
	 * the first row through it are covered. Without it or sync coverage, the bank's fetch of the rows failed partway.
	 */
	transactionsFetchedThrough: pattern(DATE),
	/** The owner's own name for the account. */
	alias: optionalText(255),
	/** The bank the owner picked for a statement-file account; only with `statementFiles`. */
	bankName: optionalText(255),
	iban: optionalText(34),
	/** The account number as the bank shows it with most digits hidden, such as `NL** **** **** 4300`. */
	maskedIdentifier: optionalText(255),
	/** False for an account the bank no longer reports. */
	isActive: nullAsMissing(z.boolean()),
	/**
	 * The current balance the bank reports at the connection's last sync, or a statement file's closing balance on its
	 * last day: `transactionsFetchedThrough`, else the newest row's day, else the day of the import.
	 */
	balance: pattern(AMOUNT),
	/** An account the owner hid. */
	hidden: nullAsMissing(z.boolean()),
	/**
	 * ISO date-time a statement file for the account was last imported; only with `statementFiles`. An account with
	 * rows, a balance or a last day is imported just now when left out.
	 */
	importedAt: nullAsMissing(isoDateTime()),
	transactions: nullAsMissing(z.array(testBankTransactionInputSchema)),
});
/**
 * One account of a {@link TestBankDataRequest}, in euros unless `currency` says otherwise. `name` is the account holder's
 * name as the bank reports it.
 */
export type TestBankAccountInput = z.output<typeof testBankAccountInputSchema>;

/**
 * `POST /test-data/bank-connections` body, a route the API registers only when it runs in test mode. It creates one
 * bank connection, authorized and synced just now unless the request says otherwise, and stores these accounts and
 * transactions for the signed-in caller as one bank fetch or statement-file import would, then refreshes the labels a
 * bank sync would (own transfers, currency exchanges, the reporting currency) and converts amounts. Owner choices (a
 * manual category, note, left out of totals, tags, account name, a statement-file account's bank, hidden) go through the app's own services.
 *
 * It writes directly only what a provider or a job sets and the route can't run on demand: the connection and its
 * last successful sync (authorization and sync need a provider session), each account's bank details (the provider's
 * account list), a statement-file import's record with its days, closing balance and last day (there is no file to
 * parse), categories from the categorization job (off in test mode), and merchant identification with the brand's
 * logo (the identification job and the logo download). A balance of a connection that never synced belongs to a
 * failed sync. It refuses what no fetch or import produces: sync coverage without both ends or ending on another day
 * than the last fetched one, sync coverage, pending rows or rows after the last day on statement-file accounts, and `importedAt` on a bank
 * connection.
 */
export const testBankDataRequestSchema = z.object({
	/** The bank's name; a default bank's when left out. */
	bankName: optionalText(255),
	/** The bank's ISO 3166 country code; the default bank's when left out. */
	bankCountry: pattern(/^[A-Z]{2}$/),
	/**
	 * Accounts on the caller's one statement-file connection instead of a new bank connection: never synced, nothing for
	 * bank settings to override.
	 */
	statementFiles: nullAsMissing(z.boolean()),
	/** ISO date-time of the connection's last successful sync; null for a connection that has never synced. */
	syncedAt: isoDateTime().nullish(),
	status: nullAsMissing(z.enum(BANK_CONNECTION_STATUSES)),
	/** The outcome of the connection's latest sync, such as `RATE_LIMITED`. */
	syncStatus: nullAsMissing(z.enum(BANK_SYNC_STATUSES)),
	/** ISO date-time the bank's consent ends. */
	consentValidUntil: nullAsMissing(isoDateTime()),
	accounts: z.array(testBankAccountInputSchema).min(1),
});
export type TestBankDataRequest = z.output<typeof testBankDataRequestSchema>;

/** `POST /test-data/bank-connections` response: the created ids, in the request's order. */
export type TestBankDataResponse = {
	connectionId: string;
	bankAccounts: Array<{id: string; transactionIds: string[]}>;
};
