import {z} from 'zod';

import type {
	BankTransactionCashFlowTreatment,
	BankTransactionCategorizationSource,
	BankTransactionCategorizationStatus,
	BankTransactionFinancialEventSource,
	BankTransactionFinancialEventType,
	CreditDebitIndicator,
} from './transactions.js';
import type {BankTransactionCategory} from './categories.js';
import {type ErrorCopy, type ErrorResponse, errorMessages} from './errors.js';
import {queryNumber} from './query.js';
import {characterText, nullAsMissing} from './request-fields.js';

export const BANK_CONNECTION_STATUSES = [
	'AUTHORIZED',
	'EXPIRED',
	'RUNNING',
	'PENDING_AUTHORIZATION',
	'CANCELLED',
	'FAILED',
] as const;
export type BankConnectionStatus = (typeof BANK_CONNECTION_STATUSES)[number];

/** How long before consent ends the owner is told to re-authorize. */
export const CONSENT_ENDING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

/** How long a bank may go without a fully successful sync before the owner is told. */
export const SYNC_BROKEN_AFTER_MS = 24 * 60 * 60 * 1000;

export const BANK_SYNC_STATUSES = [
	'IDLE',
	'QUEUED',
	'RUNNING',
	'SUCCEEDED',
	'PARTIAL',
	'FAILED',
	'RATE_LIMITED',
	'EXPIRED',
] as const;
export type BankSyncStatus = (typeof BANK_SYNC_STATUSES)[number];

/**
 * The `code` of a refused bank-connection or bank-account request:
 * - Not found (404): `connection_not_found`, `bank_account_not_found` and `join_not_found` for one that isn't the
 *   owner's.
 * - Refused (409 unless named): imported files cannot be refreshed or re-authorized (`file_connection_not_syncable`), only
 *   an imported-files account takes a balance from its owner (`balance_from_bank`), an account without
 *   `Account.bankSyncEnabled` imports files only (`bank_sync_not_enabled`, 403), a connection to remove has accounts or
 *   is still being set up (`connection_not_removable`), removing it with its accounts needs `DELETE` typed
 *   (`removal_unconfirmed`, 400), a synced account's bank comes from its connection (`bank_from_connection`) and it is
 *   removed with it (`synced_account_removal`), and accounts that can no longer be joined (`join_unavailable`).
 * - Bank sync: bank sync is off on this server (`bank_sync_unavailable`, 503), the bank left the list of banks
 *   (`bank_unavailable`, 400), the bank needs the browser's details (`browser_details_needed`, 400), the connection
 *   isn't authorized (`connection_not_authorized`, 409), Wisp holds no usable bank session (`bank_access_missing`,
 *   409), the bank's consent ended (`bank_access_ended`, 409), a sync or write already holds the connection
 *   (`sync_running`, 409), the connection changed during the sync (`connection_changed`, 409), or the sync failed
 *   before it finished (`sync_failed`, 408).
 * - Wisp's side: busy (`wisp_busy`, 503), the list of banks (`banks_unavailable`, 502), starting a connection
 *   (`connect_failed`, 500 or 502), reading the connection (`connection_unreadable`, 500) or saving a sync
 *   (`sync_not_saved`, 500).
 */
export type BankConnectionErrorCode =
	| 'file_connection_not_syncable'
	| 'balance_from_bank'
	| 'bank_sync_not_enabled'
	| 'connection_not_found'
	| 'bank_account_not_found'
	| 'join_not_found'
	| 'connection_not_removable'
	| 'removal_unconfirmed'
	| 'bank_from_connection'
	| 'synced_account_removal'
	| 'join_unavailable'
	| 'bank_sync_unavailable'
	| 'bank_unavailable'
	| 'browser_details_needed'
	| 'connection_not_authorized'
	| 'bank_access_missing'
	| 'bank_access_ended'
	| 'sync_running'
	| 'connection_changed'
	| 'sync_failed'
	| 'wisp_busy'
	| 'banks_unavailable'
	| 'connect_failed'
	| 'connection_unreadable'
	| 'sync_not_saved';

export const BANK_CONNECTION_ERROR_COPY = {
	balance_from_bank: {
		title: "This account's balance comes from its bank",
		description: 'It updates with every sync.',
	},
	bank_account_not_found: {
		title: "Couldn't find this account",
		description: 'It may have been removed, for example with its bank or import.',
	},
} satisfies Partial<Record<BankConnectionErrorCode, ErrorCopy>>;

export const BANK_CONNECTION_ERROR_MESSAGES: Record<BankConnectionErrorCode, string> = {
	...errorMessages(BANK_CONNECTION_ERROR_COPY),
	file_connection_not_syncable: "Imported accounts don't sync with a bank.",
	bank_sync_not_enabled: "This account doesn't have bank sync. Add a statement instead.",
	connection_not_found: "Couldn't find this bank connection.",
	join_not_found: "Couldn't find this join.",
	connection_not_removable: "Can't remove this bank yet. Try again in a moment.",
	removal_unconfirmed: 'Type DELETE to remove this bank connection.',
	bank_from_connection: "A synced account's bank comes from its connection.",
	synced_account_removal: 'To remove a synced account, remove its bank connection.',
	join_unavailable: 'These accounts can no longer be joined. Reload and try again.',
	bank_sync_unavailable: "Bank sync isn't available. Add a statement instead.",
	bank_unavailable: "Can't connect to this bank right now. Add a statement instead.",
	browser_details_needed:
		'This bank needs details from your browser to sync. Start the sync from Wisp in your browser.',
	connection_not_authorized: "This bank connection isn't active. Reconnect the bank.",
	bank_access_missing: 'Wisp has no access to this bank. Reconnect the bank.',
	bank_access_ended: "Wisp's access to this bank has ended. Reconnect the bank.",
	sync_running: 'This bank is syncing right now.',
	connection_changed: 'The bank connection changed during the sync. Try again.',
	sync_failed: "Couldn't sync this bank.",
	wisp_busy: 'Wisp is busy right now. Try again in a moment.',
	banks_unavailable: "Couldn't load the list of banks.",
	connect_failed: "Couldn't start connecting the bank.",
	connection_unreadable: "Couldn't process the bank connection.",
	sync_not_saved: "Couldn't save this sync.",
};

export type BankLogoReference = {metadataUrl: string};
/** `GET /bank-connections/aspsps/logos/:country/:name`. */
export type BankLogo = {url: string};

/** `GET /bank-connections/aspsps`: a bank that can be connected. */
export type BankConnectionAspsp = {
	name: string;
	country: string;
	/** Original provider URL for older clients. New clients use `logo`. */
	logoUrl?: string;
	logo?: BankLogoReference;
};

/** `POST /bank-connections/authorize` body. */
export type BankConnectionAuthorizationRequest = {
	aspspName: string;
	/** Two letters in either case, read in upper case: the bank's ISO 3166 alpha-2 country code. */
	aspspCountry: string;
};

/** `POST /bank-connections/authorize`: where to send the owner to approve access. */
export type BankConnectionAuthorizationResponse = {authorizationUrl: string};

/**
 * `DELETE /bank-connections/:connectionId` body. `keepAccounts` keeps the connection's accounts and their history as
 * imported-files accounts; otherwise they are deleted, which a connected bank confirms with `confirmation: 'DELETE'`.
 */
export type BankConnectionRemoveRequest = {confirmation?: string; keepAccounts?: boolean};

export type BankAccountBalance = {
	name: string | null;
	balanceType: string;
	amount: string;
	currency: string;
	lastChangeDateTime: string | null;
	referenceDate: string | null;
	observedAt: string;
	isPrimary: boolean;
};

/**
 * Where an account's current balance comes from: the bank sync reported it (`bank`), the imported statements state
 * it (`file`), or the owner entered it for an imported-files account (`stated`), with later imported rows added.
 * Between a statement's balance and an entered one, the one stated for the later day wins, the entered one on a tie.
 */
export const BANK_ACCOUNT_BALANCE_SOURCES = ['bank', 'file', 'stated'] as const;
export type BankAccountBalanceSource = (typeof BANK_ACCOUNT_BALANCE_SOURCES)[number];

export type BankAccount = {
	id: string;
	name: string | null;
	details: string | null;
	alias: string | null;
	currency: string;
	cashAccountType: string | null;
	usage: string | null;
	maskedIdentifier: string | null;
	currentBalanceAmount: string | null;
	currentBalanceType: string | null;
	/** Approximate: the current balance converted at `baseCurrencyRateDate`'s rate, to the cent. */
	currentBalanceInBaseCurrency: string | null;
	/** The day of the rate used; null when no conversion was needed or possible. */
	baseCurrencyRateDate: string | null;
	/** When the balance was reported; for an imported-files account midnight UTC of the day it applies to. */
	balanceUpdatedAt: string | null;
	/** Null when `currentBalanceAmount` is. */
	balanceSource: BankAccountBalanceSource | null;
	/**
	 * For `file` and `stated`: the day the balance was stated, by the statement or by the owner (`YYYY-MM-DD`). Null
	 * otherwise.
	 */
	balanceSourceDate: string | null;
	isActive: boolean;
	/** The owner hid the account: it leaves the account lists and the balance total, and its rows count in no total. */
	isHidden: boolean;
	/**
	 * The bank the account is held at, as shown: its connection's bank for a synced account; for an imported-files account
	 * the bank its statements named or the owner chose; null when nothing names one (none, or only a BIC).
	 */
	bankName: string | null;
	/** The bank's latest reported balances; always empty for an imported-files account. */
	latestBalances: BankAccountBalance[];
	/** The join into this account that can still be undone; null when there is none. */
	joinUndo?: BankAccountJoinUndo | null;
};

/**
 * A join the owner can take back with `POST /bank-connections/join/undo/:undoId` until `undoableUntil`, answered with 204:
 * the imported account comes back with its settings, imports and transactions, the joined account gets back exactly its
 * own transactions as they were before the join, and the pair is kept apart. All or nothing: refused with
 * {@link BankAccountJoinUndoError} when anything changed the joined account's transactions since. Undoing again answers
 * 204 and changes nothing.
 */
export type BankAccountJoinUndo = {
	undoId: string;
	importedAccountId: string;
	undoableUntil: string;
	/**
	 * What is left until `undoableUntil` when the API answers, in every answer. The web app counts it from the answer's arrival, for a
	 * device whose clock is wrong, and keeps only that moment.
	 */
	undoableForMs?: number;
};

/**
 * Why a join can't be undone (410): its hour has passed (`undo_expired`), or a sync, an edit or an import changed the
 * joined account's transactions since, or anything changed its imports (`undo_changed`). Nothing was changed.
 */
export const BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES = ['undo_expired', 'undo_changed'] as const;
export type BankAccountJoinUndoErrorCode = (typeof BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES)[number];
export type BankAccountJoinUndoError = ErrorResponse<BankAccountJoinUndoErrorCode>;

export const BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES: Record<BankAccountJoinUndoErrorCode, string> = {
	undo_expired: 'A join can be undone for one hour. That hour has passed.',
	undo_changed: "This account or its imports changed since the join, so it can't be undone.",
};

/**
 * `PUT /bank-connections/:connectionId/accounts/:accountId/balance`: the balance of an imported-files account today,
 * answered with the account. A signed decimal with at most two decimals, such as `-12.50`.
 */
export type SetBankAccountBalanceRequest = {amount: string};

/** The longest name an owner can give an account. */
export const BANK_ACCOUNT_ALIAS_MAX_LENGTH = 100;

/**
 * `PATCH /bank-connections/:connectionId/accounts/:accountId`: the owner's name for the account (null or blank goes back
 * to the bank's name), whether it is hidden, and for an imported-files account its bank (409 for a synced account,
 * whose bank is its connection's), answered with the account. Each field left out stays as it is.
 */
export type UpdateBankAccountRequest = {alias?: string | null; isHidden?: boolean; bankName?: string};

/** The longest bank name an owner can give an imported-files account. */
export const BANK_ACCOUNT_BANK_NAME_MAX_LENGTH = 100;

/** Why an imported-files account may be the same account as a synced one. */
export const BANK_ACCOUNT_JOIN_MATCHES = ['iban', 'bank'] as const;
export type BankAccountJoinMatch = (typeof BANK_ACCOUNT_JOIN_MATCHES)[number];

/**
 * `GET /bank-connections/join-candidates`: an imported-files account that may be the same account as a synced one, which
 * the owner has neither joined nor kept apart. `iban`: same IBAN and currency. `bank`: same bank and currency, the
 * imported account has no IBAN, both have the same cash account type when both have one, and no `iban` candidate
 * holds the synced account.
 */
export type BankAccountJoinCandidate = {
	importedAccountId: string;
	syncedAccountId: string;
	syncedConnectionId: string;
	match: BankAccountJoinMatch;
	importedTransactionCount: number;
	/** The imported account's first and last booking dates; null without rows. */
	importedFrom: string | null;
	importedThrough: string | null;
};

export type BankAccountJoinPair = {importedAccountId: string; syncedAccountId: string};

/**
 * `POST /bank-connections/join`: joins each pair in `join` (the imported account's rows move into the synced account, the
 * bank's rows win on days both have, the owner's category, note and tags carry over, and the imported account goes) and
 * records each pair in `keepApart` so it is not offered again. Answered with 204. Each joined account then carries a
 * `joinUndo` for one hour.
 *
 * An imported account can be in `join` once (400 for twice, or for a pair in both lists) and in any number of
 * `keepApart` pairs. A `keepApart` pair of an account that `join` joins is accepted and not recorded: the account is
 * gone. Pairs in `keepApart` are recorded after every join succeeded; a 409 on the way can leave earlier joins done.
 */
export type BankAccountJoinRequest = {join: BankAccountJoinPair[]; keepApart: BankAccountJoinPair[]};

/**
 * `DELETE /bank-connections/:connectionId/accounts/:accountId` body: deletes an imported-files account with its rows and
 * the imports that wrote only to it, for good, which the owner confirms with `confirmation: 'DELETE'`. A synced account
 * goes with its connection's removal instead.
 */
export type BankAccountRemoveRequest = {confirmation: 'DELETE'};

/** `GET /bank-connections`: one connected bank and its accounts. */
export type BankConnection = {
	id: string;
	provider: string;
	aspspName: string;
	aspspCountry: string;
	logo?: BankLogoReference;
	status: BankConnectionStatus;
	consentValidUntil: string | null;
	/** The last run that fetched anything, including partial runs. */
	lastSyncedAt: string | null;
	/** The last run that fetched everything; null when none has. */
	lastSuccessfulSyncAt: string | null;
	createdAt: string;
	nextSyncAt: string | null;
	syncStatus: BankSyncStatus;
	/** The reporting currency; null while there is none or its amounts are being converted (`GET /reporting-currency`). */
	baseCurrency: string | null;
	bankAccounts: BankAccount[];
};

/** The provider of the connection that holds the accounts of imported statement files. */
export const FILE_CONNECTION_PROVIDER = 'file';

const CONNECTED: readonly BankConnectionStatus[] = ['AUTHORIZED', 'EXPIRED'];

/**
 * Whether the account has data of its own: a connected bank, or a statement account. Removing the last import leaves
 * the file connection without accounts, which is no data.
 */
export const holdsBankData = ({
	provider,
	status,
	bankAccounts,
}: Pick<BankConnection, 'provider' | 'status'> & {bankAccounts: readonly unknown[]}) =>
	CONNECTED.includes(status) && (provider !== FILE_CONNECTION_PROVIDER || bankAccounts.length > 0);

/** `GET /bank-connections/:connectionId/transactions` query. */
export type BankConnectionTransactionsQuery = {limit?: number};

export type BankConnectionTransaction = {
	id: string;
	bookingDate: string | null;
	valueDate: string | null;
	amount: string;
	currency: string;
	creditDebitIndicator: CreditDebitIndicator;
	transactionStatus: string | null;
	description: string | null;
	displayDescription: string;
	/** Path of the merchant's logo image, null when no confirmed logo exists. */
	merchantLogoUrl: string | null;
	counterpartyName: string | null;
	category: BankTransactionCategory | null;
	categoryStatus: BankTransactionCategorizationStatus;
	categorySource: BankTransactionCategorizationSource | null;
	financialEventType: BankTransactionFinancialEventType | null;
	financialEventSource: BankTransactionFinancialEventSource | null;
	financialEventRuleVersion: string | null;
	cashFlowTreatment: BankTransactionCashFlowTreatment;
	categoryConfidence: string | null;
	merchantCategoryCode: string | null;
	remittanceInformation: string | null;
};

/** `GET /bank-connections/:connectionId/transactions`: the connection's latest rows. */
export type BankConnectionTransactionsResponse = {
	transactions: BankConnectionTransaction[];
	total: number;
};

/** `POST /bank-connections/:connectionId/refresh`: the finished run, or no content when it synced moments ago. */
export type BankSyncRun = {
	id: string;
	status: BankSyncStatus;
	startedAt: string;
	finishedAt: string | null;
	requestedFrom: string | null;
	requestedTo: string | null;
	accountsFetched: number;
	balancesFetched: number;
	transactionsFetched: number;
	transactionsAdded: number;
	rateLimitSource: 'enable-banking' | null;
	retryAfterSeconds: number | null;
};

export const bankConnectionAuthorizationRequestSchema = z.object({
	aspspName: characterText(1, 255),
	aspspCountry: z
		.string()
		.toUpperCase()
		.regex(/^[A-Z]{2}$/),
}) satisfies z.ZodType<BankConnectionAuthorizationRequest>;

/** The query the bank's authorization page sends back to `GET /bank-connections/callback`. */
export const bankConnectionCallbackQuerySchema = z.object({
	state: characterText(0, 256).optional(),
	code: characterText(0, 4096).optional(),
	error: characterText(0, 100).optional(),
	error_description: characterText(0, 1000).optional(),
});
export type BankConnectionCallbackQuery = z.output<typeof bankConnectionCallbackQuerySchema>;

export const bankConnectionRemoveRequestSchema = z.object({
	confirmation: nullAsMissing(z.string()),
	keepAccounts: nullAsMissing(z.boolean()),
}) satisfies z.ZodType<BankConnectionRemoveRequest>;

export const BANKING_BALANCE_AMOUNT_INVALID = 'Enter an amount with at most two decimals.';

export const setBankAccountBalanceRequestSchema = z.object({
	amount: z
		.string({error: BANKING_BALANCE_AMOUNT_INVALID})
		.regex(/^-?\d{1,12}(\.\d{1,2})?$/, BANKING_BALANCE_AMOUNT_INVALID),
}) satisfies z.ZodType<SetBankAccountBalanceRequest>;

export const BANKING_ACCOUNT_BANK_NAME_REQUIRED = "Enter the bank's name.";

export const updateBankAccountRequestSchema = z.object({
	alias: characterText(0, BANK_ACCOUNT_ALIAS_MAX_LENGTH).nullish(),
	isHidden: z.boolean().optional(),
	bankName: z
		.string({error: BANKING_ACCOUNT_BANK_NAME_REQUIRED})
		.regex(/\S/, BANKING_ACCOUNT_BANK_NAME_REQUIRED)
		.pipe(characterText(0, BANK_ACCOUNT_BANK_NAME_MAX_LENGTH))
		.optional(),
}) satisfies z.ZodType<UpdateBankAccountRequest>;

/** The most pairs each list of `POST /bank-connections/join` takes. */
export const BANK_ACCOUNT_JOIN_MAX_PAIRS = 100;

const bankAccountJoinPairs = z
	.array(z.object({importedAccountId: z.uuidv4(), syncedAccountId: z.uuidv4()}))
	.max(BANK_ACCOUNT_JOIN_MAX_PAIRS);

export const bankAccountJoinRequestSchema = z.object({
	join: bankAccountJoinPairs,
	keepApart: bankAccountJoinPairs,
}) satisfies z.ZodType<BankAccountJoinRequest>;

export const BANKING_ACCOUNT_REMOVAL_CONFIRMATION_REQUIRED = 'Type DELETE to delete this account.';

export const bankAccountRemoveRequestSchema = z.object({
	confirmation: z.literal('DELETE', {error: BANKING_ACCOUNT_REMOVAL_CONFIRMATION_REQUIRED}),
}) satisfies z.ZodType<BankAccountRemoveRequest>;

export const BANK_CONNECTION_TRANSACTIONS_DEFAULT_LIMIT = 25;
export const BANK_CONNECTION_TRANSACTIONS_MAX_LIMIT = 100;

export const bankConnectionTransactionsQuerySchema = z.object({
	limit: queryNumber(z.int().min(1).max(BANK_CONNECTION_TRANSACTIONS_MAX_LIMIT)).default(
		BANK_CONNECTION_TRANSACTIONS_DEFAULT_LIMIT,
	),
}) satisfies z.ZodType<BankConnectionTransactionsQuery>;
