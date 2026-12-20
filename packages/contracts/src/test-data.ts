import type {BankTransactionCategory} from './categories.js';
import type {BankConnectionStatus, BankSyncStatus} from './connections.js';
import type {TagColor} from './tags.js';
import type {
	BankTransactionCategorizationSource,
	BankTransactionCategorizationStatus,
	BankTransactionType,
} from './transactions.js';

/**
 * One transaction of a {@link TestBankAccountInput}. The amount is signed: negative is money out. Category fields left
 * out keep a new row's state: no category, waiting to be categorized.
 */
export type TestBankTransactionInput = {
	amount: string;
	/**
	 * `YYYY-MM-DD`; null for a pending row the bank has not booked, which then needs a `transactionDate`. As in a bank
	 * fetch, the stored row takes the transaction date as its booking date.
	 */
	bookingDate: string | null;
	/** `YYYY-MM-DD`, the day the payment happened when the bank reports one apart from the booking date. */
	transactionDate?: string;
	/** A pending row; booked when left out. Statement files hold booked rows only. */
	pending?: boolean;
	/** The row's currency; the account's when left out. */
	currency?: string;
	/** The amount the payer instructed, in `instructedCurrency`, as banks report for a payment in another currency. */
	instructedAmount?: string;
	instructedCurrency?: string;
	/** The bank's exchange rate for a payment in another currency, as units of `exchangeRateUnitCurrency`. */
	exchangeRate?: string;
	exchangeRateUnitCurrency?: string;
	/** The kind of rate the bank reports, such as `SPOT`. */
	exchangeRateType?: string;
	description?: string;
	counterpartyName?: string;
	counterpartyIban?: string;
	/** The bank's reference for the booking, which statement file import matches on. */
	entryReference?: string;
	/** `OTHER` when left out; otherwise sent as the bank's transaction code. */
	transactionType?: BankTransactionType;
	merchantCategoryCode?: string;
	/** The bank's own classification of the payment, such as `Card payment`. */
	bankTransactionDescription?: string;
	/** The account balance the bank reports after the payment. */
	balanceAfterAmount?: string;
	balanceAfterCurrency?: string;
	/** The payment reference the payer gave, under its scheme such as `RF`. */
	referenceNumber?: string;
	referenceNumberScheme?: string;
	category?: BankTransactionCategory | null;
	categoryStatus?: BankTransactionCategorizationStatus;
	/** `MANUAL` sets `category` as the owner would; other sources store the categorization job's result. */
	categorySource?: BankTransactionCategorizationSource | null;
	categorySuggestions?: BankTransactionCategory[];
	/** `YYYY-MM-DD`: the row is past the owner's AI allowance and waits to be categorized from this day. */
	categoryWaitingUntil?: string;
	note?: string;
	leftOutOfTotals?: boolean;
	/** Tags on the row, created for the caller by name; rows that name the same tag share it. */
	tags?: TestTagInput[];
	/** The payee as merchant identification would name it. */
	merchant?: TestMerchantInput;
};

/** A tag on a row, created for the caller by name in this colour. */
export type TestTagInput = {name: string; color: TagColor};

/** A payee identified as a business. Rows naming the same brand share its logo. */
export type TestMerchantInput = {
	brand: string;
	/** Base64 image bytes of the brand's logo, replacing any image an earlier call stored for the brand. */
	logo?: string;
};

/**
 * One account of a {@link TestBankDataRequest}, in euros unless `currency` says otherwise. `name` is the account holder's
 * name as the bank reports it.
 */
export type TestBankAccountInput = {
	name?: string;
	currency?: string;
	/** The ISO 20022 account type the bank reports, such as `CACC` or `SVGS`. */
	cashAccountType?: string;
	/**
	 * `YYYY-MM-DD`: the days a complete bank fetch covered for the account, which make the days between final for file
	 * import. Both or neither; the fetch's last day is `syncCoveredThrough`.
	 */
	syncCoveredFrom?: string;
	syncCoveredThrough?: string;
	/**
	 * `YYYY-MM-DD`: the last day bank sync has fetched transactions for, or a statement file's last day; the days from
	 * the first row through it are covered. Without it or sync coverage, the bank's fetch of the rows failed partway.
	 */
	transactionsFetchedThrough?: string;
	/** The owner's own name for the account. */
	alias?: string;
	/** The bank the owner picked for a statement-file account; only with `statementFiles`. */
	bankName?: string;
	iban?: string;
	/** The account number as the bank shows it with most digits hidden, such as `NL** **** **** 4300`. */
	maskedIdentifier?: string;
	/** False for an account the bank no longer reports. */
	isActive?: boolean;
	/**
	 * The current balance the bank reports at the connection's last sync, or a statement file's closing balance on its
	 * last day: `transactionsFetchedThrough`, else the newest row's day, else the day of the import.
	 */
	balance?: string;
	/** An account the owner hid. */
	hidden?: boolean;
	/**
	 * ISO date-time a statement file for the account was last imported; only with `statementFiles`. An account with
	 * rows, a balance or a last day is imported just now when left out.
	 */
	importedAt?: string;
	transactions?: TestBankTransactionInput[];
};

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
export type TestBankDataRequest = {
	/** The bank's name; a default bank's when left out. */
	bankName?: string;
	/** The bank's ISO 3166 country code; the default bank's when left out. */
	bankCountry?: string;
	/**
	 * Accounts on the caller's one statement-file connection instead of a new bank connection: never synced, nothing for
	 * bank settings to override.
	 */
	statementFiles?: boolean;
	/** ISO date-time of the connection's last successful sync; null for a connection that has never synced. */
	syncedAt?: string | null;
	status?: BankConnectionStatus;
	/** The outcome of the connection's latest sync, such as `RATE_LIMITED`. */
	syncStatus?: BankSyncStatus;
	/** ISO date-time the bank's consent ends. */
	consentValidUntil?: string;
	accounts: TestBankAccountInput[];
};

/** `POST /test-data/bank-connections` response: the created ids, in the request's order. */
export type TestBankDataResponse = {
	connectionId: string;
	bankAccounts: Array<{id: string; transactionIds: string[]}>;
};
