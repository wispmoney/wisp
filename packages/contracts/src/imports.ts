import {z} from 'zod';

import {ECB_CURRENCIES} from './ecb-currencies.js';
import {FRANKFURTER_CURRENCIES} from './frankfurter-currencies.js';
import {type ErrorCopy, type ErrorResponse, errorMessage, errorMessages} from './errors.js';
import {characterText} from './request-fields.js';

/**
 * The format of a drop's files; `mixed` when the drop held files of more than one format, or bank CSV exports of
 * more than one layout. `csv` is a bank's CSV export, whose layout `BankImportSummary.layout` names.
 */
export const BANK_IMPORT_FORMATS = [
	'camt053',
	'mt940',
	'abnAmroTxt',
	'revolutCsv',
	'revolutXlsx',
	'csv',
	'ofx',
	'mixed',
] as const;
export type BankImportFormat = (typeof BANK_IMPORT_FORMATS)[number];

/** Why a drop was refused. A refused drop writes nothing. */
export const BANK_IMPORT_ERROR_CODES = [
	'unsupported_format',
	/**
	 * A file laid out like a bank's CSV export (`layout` names it) whose rows do not read the way that export's do:
	 * a moved column, another date format, an invalid IBAN or balances that do not follow the amounts.
	 */
	'layout_not_recognized',
	/**
	 * A file no reader claims that reads as a table (delimited text, or a workbook that is no Revolut statement): its
	 * columns can be worked out (`POST /bank-imports/layout-proposals`) when `BankImportList.mapper` is on.
	 */
	'layout_unknown',
	/**
	 * An Office file Wisp can't open: protected with a password, older than Excel 97, or no workbook. The owner downloads
	 * the same data as a file Wisp reads.
	 */
	'legacy_xls_not_supported',
	/** A PDF statement: the owner downloads the same data as a file Wisp reads. */
	'pdf_not_supported',
	'file_too_large',
	/** The drop's files together are larger than 25 MB. */
	'drop_too_large',
	'archive_too_large',
	'too_many_files',
	'too_many_rows',
	'parse_failed',
	'parse_timeout',
	/** More than one synced account fits a statement: the owner chooses one. */
	'ambiguous_target_account',
	/**
	 * A statement that names no account was routed by its bank to a synced account, but fewer than half of its rows
	 * within that account's stored dates are found there: the owner confirms or chooses the account.
	 */
	'target_account_unconfirmed',
	'target_account_mismatch',
	/**
	 * A statement names an account by an id that is no IBAN which another bank's statements already use: its BIC or
	 * bank differs from the one the imported account records, or from another statement's in the drop.
	 */
	'account_bank_conflict',
	'account_busy',
	'multiple_bank_connections',
	/** Other drops took every upload slot for too long (HTTP 503 with `Retry-After`): the same files can be sent again. */
	'import_busy',
	/**
	 * A table whose rows name more than one account (such as a budgeting app's export of all its accounts) without an
	 * IBAN per row to tell them apart: the owner exports one account at a time.
	 */
	'several_accounts',
	/** The column mapper's answer was not a layout that reads every row of the file. */
	'layout_not_mappable',
	/** The column mapper is off, or its model failed, timed out or had no credit. */
	'mapper_unavailable',
	/** The owner asked for the columns of 5 files in the last 24 hours; `retryAt` says when the next one may. */
	'mapper_limit_reached',
	/** The proposal is more than an hour old: work out the columns again. */
	'layout_proposal_expired',
	/** The owner has 50 saved layouts: remove one first. */
	'layout_limit_reached',
	/** The drop would give the owner more than `BANK_IMPORT_MAX_IMPORTED_ACCOUNTS` imported accounts. */
	'account_limit_reached',
] as const;
export type BankImportErrorCode = (typeof BANK_IMPORT_ERROR_CODES)[number];

/** An account the owner can choose for a statement, with the fields the Connections page names accounts by. */
export type BankImportAccountCandidate = {
	bankAccountId: string;
	name: string | null;
	details: string | null;
	alias: string | null;
	cashAccountType: string | null;
	maskedIdentifier: string | null;
	currency: string;
	/** The account's bank: its connection's for a synced account, the recorded one for an imported account, else `UNKNOWN_BANK`. */
	bankName: string;
	/** Whether this is an imported-files account rather than one bank sync holds. */
	imported: boolean;
};

/**
 * A statement of a file that names no account, which needs the owner to choose its account. It is answered with
 * the key `<bank>:<currency>` in `accountChoices`; besides `candidates`, the owner can choose `new`.
 */
export type BankImportAccountQuestion = {
	bank: string;
	currency: string;
	candidates: BankImportAccountCandidate[];
	/**
	 * Whether `new` creates an account. False once the imported-files account of this bank and currency exists: it is
	 * then among `candidates`, and `new` goes to it.
	 */
	newAccount: boolean;
	/**
	 * The rows as the owner's saved layout of a file with no header that names no account read them, when one did: it
	 * recognises the file by its columns alone, so nothing in it shows it is this bank's, and the owner checks them on
	 * every drop. Null for any other question.
	 */
	layoutPreview: BankImportLayoutPreview | null;
};

/** The body of a refused `POST /bank-imports`. */
export type BankImportError = ErrorResponse<BankImportErrorCode> & {
	/** The refused file's 1-based position in the request; null when the refusal is about the whole drop. */
	file: number | null;
	/**
	 * On `ambiguous_target_account` and `target_account_unconfirmed`: every statement of the drop that names no
	 * account and needs an answer, one per bank and currency. A statement that names its account (by IBAN or another
	 * id) is not listed; the owner names its account in `bankAccountId` instead.
	 */
	accountQuestions?: BankImportAccountQuestion[];
	/** On `layout_not_recognized`: the id of the bank CSV layout the file looked like, such as `ing-nl`. */
	layout?: string;
	/** On `mapper_limit_reached`: when the owner may ask again (ISO 8601). */
	retryAt?: string;
};

/** An account an import wrote to. Accounts removed since (for example by an undo) are left out. */
type BankImportAccount = {
	id: string;
	name: string | null;
	currency: string;
	created: boolean;
	/** Removing the import removes this imported-files account too: every row it holds came from this import. */
	removedWithImport: boolean;
};

/**
 * Entries missing between two statements of one account: the later one opens at a balance `amount` away from the
 * earlier one's closing balance. `from` is the earlier statement's closing day, `to` the later one's opening day.
 */
export type BankImportStatementGap = {
	bankAccountId: string;
	from: string;
	to: string;
	/** What the missing entries add up to: the later opening balance minus the earlier closing balance, signed. */
	amount: string;
	currency: string;
};

/** An account the owner can give a balance (`SetBankAccountBalanceRequest`). */
type BankImportAccountWithoutBalance = {
	id: string;
	name: string | null;
	currency: string;
};

/**
 * `POST /bank-imports` (201), each item of `GET /bank-imports`, newest first, and the answer to resolving a doubtful
 * row. The request may carry one of two optional multipart text fields, never both:
 * - `bankAccountId`: the account a drop of one account's statements goes to.
 * - `accountChoices`: a JSON object answering `accountQuestions`, from `<bank>:<currency>` (for example
 *   `Revolut:EUR`) to a bank account id or `new` (the imported-files account of that bank and currency, created when
 *   missing). A statement with a key goes where it says; the others are routed automatically.
 * Either may come with `bankId`, the bank the user picked: a `BANK_LIST` id or `OTHER_BANK_ID`, and any other value is
 * refused (400). The import records it. Either may also come with `importId`, a UUID the client makes for this import
 * and the summary returns as `id`. Sending an import again with its `importId` saves nothing
 * more: the answer is the saved import's summary. A preview ignores it.
 */
export type BankImportSummary = {
	id: string;
	/** The bank the user picked for the drop (a `BANK_LIST` id or `OTHER_BANK_ID`); null when they picked none. */
	bankId: string | null;
	format: BankImportFormat;
	/** The bank CSV layout the drop's files were read with (such as `ing-nl`) when `format` is `csv`; else null. */
	layout: string | null;
	filesCount: number;
	rowsParsed: number;
	rowsAdded: number;
	/** Rows found already stored: the three ladder counts below, plus doubtful rows resolved as duplicates. */
	rowsAlreadyPresent: number;
	/** Found by the bank reference. */
	rowsMatchedByReference: number;
	/** Found by amount, value date and balance after. */
	rowsMatchedByBalance: number;
	/** Found by amount on the same day, or the only candidate within three days. */
	rowsMatchedByDate: number;
	/** Rows held for the owner to decide, still open. */
	rowsDoubtful: number;
	/**
	 * Rows on days bank sync is final for (it fetched them completely and will not read them again) that sync never
	 * sent and that match none of its rows: not added and not asked about, but listed under
	 * `GET /bank-imports/:importId/never-sent-rows` for the owner to add. Counts those still not added.
	 */
	rowsNotInBank: number;
	/**
	 * The import's rows a later bank sync removed: on days it is final for, it never sent them and took over none of
	 * them. Listed under `GET /bank-imports/:importId/never-sent-rows` for the owner to add back. Counts those still
	 * not added back; `rowsAdded` no longer counts them.
	 */
	rowsRemovedBySync: number;
	/** Earliest and latest booking date in the drop; null when it held no entries. */
	dateFrom: string | null;
	dateTo: string | null;
	accounts: BankImportAccount[];
	/**
	 * The imported-files accounts this import wrote to that have no balance: neither their rows state one nor has
	 * the owner entered one. Empty for synced accounts.
	 */
	accountsWithoutBalance: BankImportAccountWithoutBalance[];
	/**
	 * Where a statement of the drop does not open at the balance the statement before it (same account and format)
	 * closed at, in drop order: entries between them are missing from the files. The rows that are there are imported.
	 * On a synced account only the days outside its bank sync coverage are listed, each uncovered stretch as one gap.
	 */
	statementGaps: BankImportStatementGap[];
	createdAt: string;
};

/**
 * What the import would do with a drop's rows, matched against what Wisp holds when the preview runs, as the import's
 * `BankImportSummary` counts them. A bank sync or another import before the import can change them; the import's
 * own summary is then the one that holds.
 */
export type BankImportPreviewCounts = {
	/** Rows the import adds. */
	rowsAdded: number;
	/** Rows already in Wisp, or stated twice in the drop. */
	rowsAlreadyPresent: number;
	/** Rows the import holds for the owner to decide. */
	rowsDoubtful: number;
	/** Rows on days bank sync is final for that it never sent: not added, listed for the owner to add. */
	rowsNotInBank: number;
};

/** An account a previewed drop would write to: one it finds, or one the import would create (`id` null). */
export type BankImportPreviewAccount = BankImportPreviewCounts & {
	/** The account found; null for an imported-files account the import creates. */
	id: string | null;
	/** The account's name as stored, or the name a created account gets. */
	name: string | null;
	/** The owner's name for a found account (`UpdateBankAccountRequest`); null otherwise. */
	alias: string | null;
	/** A found account's fields the web names accounts by, as `BankAccount` has them; null for a created one. */
	details: string | null;
	cashAccountType: string | null;
	maskedIdentifier: string | null;
	currency: string;
	/** The bank of a synced account's connection, else the bank the file's format or layout names; null when none does. */
	bankName: string | null;
	/** Whether the rows go to an imported-files account rather than one bank sync holds. */
	imported: boolean;
	/**
	 * The rows the import adds to this account from the drop as if it held none yet: a payment that several statements
	 * or export formats state counted once, a row the import would ask about not counted.
	 */
	rowCount: number;
	/** Earliest and latest day of those rows; null when it has none. */
	dateFrom: string | null;
	dateTo: string | null;
};

export type BankImportPreviewOutcome = 'add' | 'already_present' | 'doubtful' | 'not_in_bank';

/** A row of a previewed drop, with the day and name its transaction shows once imported. Never stored. */
export type BankImportPreviewRow = {
	date: string | null;
	name: string;
	amount: string;
	currency: string;
	/** Its account's place in `BankImportPreview.accounts`. */
	account: number;
	outcome: BankImportPreviewOutcome;
};

/**
 * `POST /bank-imports/preview` (200): the drop of `POST /bank-imports`, with the same fields, limits and refusals
 * (account questions included), read and routed without writing anything. A refused drop counts as a layout miss
 * exactly as the upload's refusal would. Sending the same files and fields to `POST /bank-imports` imports them.
 */
export type BankImportPreview = BankImportPreviewCounts & {
	rowCount: number;
	dateFrom: string | null;
	dateTo: string | null;
	/** One per account, in the order the import's summary lists them. */
	accounts: BankImportPreviewAccount[];
	/** Every row of the files, newest first, rows stated twice included: as many per outcome as the counts say. */
	rows: BankImportPreviewRow[];
};

/** A row as the statement file states it. Amounts are signed decimal strings; dates are `YYYY-MM-DD`. */
export type BankImportFileRow = {
	bookingDate: string | null;
	valueDate: string | null;
	amount: string;
	currency: string;
	balanceAfter: string | null;
	bankReference: string | null;
	counterpartyName: string | null;
	description: string | null;
	remittanceInformation: string | null;
};

/** A stored transaction a doubtful row may be. */
export type BankImportDoubtfulCandidate = {
	id: string;
	transactionDate: string | null;
	bookingDate: string | null;
	valueDate: string | null;
	amount: string;
	currency: string;
	displayDescription: string | null;
	counterpartyName: string | null;
};

/** Each item of `GET /bank-imports/:importId/doubtful-rows`: open rows only, in booking order. */
export type BankImportDoubtfulRow = {
	id: string;
	bankAccountId: string;
	row: BankImportFileRow;
	/**
	 * Null for a file row held out of history. Otherwise the row is already in history as this transaction, added by
	 * the import, and a later bank sync brought look-alikes (the candidates) that may be the same payment.
	 */
	importedTransactionId: string | null;
	/** The candidates that still exist. */
	candidates: BankImportDoubtfulCandidate[];
};

const BANK_IMPORT_DOUBTFUL_DECISIONS = ['new', 'duplicate'] as const;
export type BankImportDoubtfulDecision = (typeof BANK_IMPORT_DOUBTFUL_DECISIONS)[number];

/**
 * `POST /bank-imports/:importId/doubtful-rows/:rowId/resolve`, answered with the import's `BankImportSummary`.
 * `new` adds the row; `duplicate` names the candidate it already is (`transactionId`) and adds nothing. For a row
 * already in history (`importedTransactionId`), `new` keeps both, and `duplicate` removes the imported row after
 * moving its manual category and own-transfer choice to the candidate where that has none.
 */
export const resolveBankImportDoubtfulRowRequestSchema = z
	.object({
		decision: z.enum(BANK_IMPORT_DOUBTFUL_DECISIONS),
		/** Required for `duplicate`: one of the row's current candidates. Read only for `duplicate`. */
		transactionId: z.unknown().optional(),
	})
	.superRefine(({decision, transactionId}, context) => {
		if (decision === 'duplicate' && !z.uuidv4().safeParse(transactionId).success)
			context.addIssue({code: 'custom', path: ['transactionId'], message: 'Invalid UUID'});
	})
	.transform(({decision, transactionId}): {decision: BankImportDoubtfulDecision; transactionId?: string} =>
		decision === 'duplicate' ? {decision, transactionId: transactionId as string} : {decision},
	);
export type ResolveBankImportDoubtfulRowRequest = z.output<typeof resolveBankImportDoubtfulRowRequestSchema>;

/**
 * Each item of `GET /bank-imports/:importId/decided-rows`: a doubtful row the owner answered, in booking order.
 * `transaction` is the row `new` added or kept, or the transaction `duplicate` named; null once it is deleted.
 */
export type BankImportDecidedRow = {
	id: string;
	bankAccountId: string;
	row: BankImportFileRow;
	decision: BankImportDoubtfulDecision;
	transaction: BankImportDoubtfulCandidate | null;
};

/**
 * Why a row of the import is listed as one the bank never sent. `not_in_bank`: the file's row was not added.
 * `removed_by_sync`: the row was added, and a later sync removed it.
 */
export const BANK_IMPORT_NEVER_SENT_KINDS = ['not_in_bank', 'removed_by_sync'] as const;
export type BankImportNeverSentKind = (typeof BANK_IMPORT_NEVER_SENT_KINDS)[number];

/**
 * Each item of `GET /bank-imports/:importId/never-sent-rows`: a row of the import on a day bank sync is final for
 * that sync never sent, still not added, in booking order.
 */
export type BankImportNeverSentRow = {
	id: string;
	kind: BankImportNeverSentKind;
	bankAccountId: string;
	row: BankImportFileRow;
};

/** What one drop may hold. */
export const BANK_IMPORT_DROP_LIMITS = {
	MAX_FILE_BYTES: 10 * 1024 * 1024,
	MAX_FILES_PER_DROP: 20,
	MAX_DROP_BYTES: 25 * 1024 * 1024,
	MAX_ARCHIVE_ENTRIES: 500,
	MAX_ROWS_PER_DROP: 20_000,
};

/** At most this many rows per `AddBankImportNeverSentRowsRequest`. */
export const BANK_IMPORT_MAX_ROWS_PER_ADD = 500;

/**
 * `POST /bank-imports/:importId/never-sent-rows/add`, answered with the import's `BankImportSummary`: adds the rows
 * as rows of the import, all or none, a removed row with the manual category and own-transfer choice it had. A row
 * is added once (409 after), and bank sync never removes it.
 */
export const addBankImportNeverSentRowsRequestSchema = z.object({
	/** 1 to `BANK_IMPORT_MAX_ROWS_PER_ADD` ids of the import's never-sent rows. */
	rowIds: z.array(z.uuidv4()).min(1).max(BANK_IMPORT_MAX_ROWS_PER_ADD),
});
export type AddBankImportNeverSentRowsRequest = z.output<typeof addBankImportNeverSentRowsRequestSchema>;

/**
 * `GET /bank-imports`: the owner's imports, newest first, and whether the deployment works out the columns of a
 * table it does not know (`POST /bank-imports/layout-proposals`).
 */
export type BankImportList = {
	imports: BankImportSummary[];
	mapper: boolean;
};

export const BANK_IMPORT_LAYOUT_FIELDS = [
	'date',
	/** The date the payment was made, besides the date it was booked: a card purchase date. */
	'transactionDate',
	'valueDate',
	/**
	 * A card statement's settlement day and month without a year, beside the purchase date in `date`. A row is read
	 * only once it holds one; a pending word there skips the row.
	 */
	'settlementDate',
	'amount',
	/** The column whose value says whether the amount went out or came in. */
	'direction',
	'moneyOut',
	'moneyIn',
	'balance',
	'currency',
	'account',
	'counterparty',
	'counterpartyAccount',
	'description',
	/** The column that marks the rows not booked yet, which are skipped. */
	'pending',
] as const;
export type BankImportLayoutField = (typeof BANK_IMPORT_LAYOUT_FIELDS)[number];

const DATE_FIELDS: readonly BankImportLayoutField[] = ['date', 'transactionDate', 'valueDate', 'settlementDate'];

/** Whether one column can hold all of `fields`: a date that marks pending rows, or a name that is the description too. */
export function mayShareLayoutColumn(fields: readonly BankImportLayoutField[]): boolean {
	if (fields.length < 2) return true;
	if (fields.length > 2) return false;
	return fields.includes('pending')
		? fields.some((field) => DATE_FIELDS.includes(field))
		: fields.includes('counterparty') && fields.includes('description');
}

/** The ways of writing dates that a layout can read. */
export const BANK_IMPORT_DATE_FORMATS = [
	'YYYY-MM-DD',
	'YYYYMMDD',
	'DD-MM-YYYY',
	'DD/MM/YYYY',
	'MM/DD/YYYY',
	'DD.MM.YYYY',
	'YYYY/MM/DD',
	'DD-MM-YY',
	'DD/MM/YY',
	'MM/DD/YY',
	'DD.MM.YY',
	'DD MMM YYYY',
	'DD MMM YY',
	// apps/api/docs/file-import-tables.md, "Columns and cells": `YYYY.MM.DD` takes a trailing dot (`2026.10.05.`).
	'YYYY.MM.DD',
] as const;
export type BankImportDateFormat = (typeof BANK_IMPORT_DATE_FORMATS)[number];

/** A column of the file and what it holds; a field such as `description` can take several columns. */
export type BankImportLayoutColumn = {
	field: BankImportLayoutField;
	/** 1-based, as a spreadsheet shows it. */
	column: number;
	/** The column's heading in the file; null when it has none. */
	header: string | null;
	/** Read on these rows only: a file with payer and payee columns names the other party in one per direction. */
	onlyFor?: 'moneyIn' | 'moneyOut';
};

export type BankImportLayoutMapping = {
	columns: BankImportLayoutColumn[];
	/**
	 * One signed amount (negative for money out, or positive for `positiveOut`), an unsigned amount and a direction, or
	 * money out and money in in two columns.
	 */
	amount: 'signed' | 'positiveOut' | 'direction' | 'debitCredit';
	/** For `direction`: the values that mean money out and money in. */
	direction: {moneyOut: string; moneyIn: string} | null;
	/** For a balance column: whether it is the balance after the row or before it. */
	balance: 'after' | 'before' | null;
	/** The 1-based line above the table that names the account; null when a column does, or nothing does. */
	accountLine: number | null;
	dateFormat: BankImportDateFormat;
};

/** What a cell reads as in each date format that fits it, as `YYYY-MM-DD`; empty when no format fits. */
export type BankImportDateReadings = Partial<Record<BankImportDateFormat, string>>;

/** One date of the file: as written, as read, and as every other date format would read it. */
export type BankImportDateExample = {
	written: string;
	date: string;
	readAs: BankImportDateReadings;
	/** A workbook's count of days, which its owner sees as a date and never as `written`. */
	isDayCount: boolean;
};

/** A column of the file, whether the mapping uses it or not. */
export type BankImportFileColumn = {
	/** 1-based, as in `BankImportLayoutColumn`. */
	column: number;
	/** The column's heading in the file; null when it has none. */
	header: string | null;
	/**
	 * The column's first filled cell as the file writes it, a longer one cut to 60 characters with `…` as the last; null
	 * when every cell is empty. Returned once and never stored.
	 */
	example: string | null;
	/** The example as a date. A workbook reads any number as a count of days, also an amount. */
	readAs: BankImportDateReadings;
	/** A workbook's column of day counts with a heading that names a date: its owner sees dates, never `example`. */
	isDayCount: boolean;
};

/** A row of the owner's file as Wisp would store it. Amounts are signed decimal strings. */
export type BankImportLayoutPreviewRow = {
	date: string | null;
	amount: string;
	currency: string;
	counterparty: string | null;
	description: string | null;
	balanceAfter: string | null;
};

/** The owner's file read with a proposed layout; returned once and never stored. */
export type BankImportLayoutPreview = {
	rowCount: number;
	dateFrom: string | null;
	dateTo: string | null;
	/**
	 * The first 5 rows, and the last 2 when there are more than 7. In an account question: the first 2 rows of each
	 * file, at most 10, and no last rows.
	 */
	firstRows: BankImportLayoutPreviewRow[];
	lastRows: BankImportLayoutPreviewRow[];
	/** Money in and money out per currency, both as positive decimal strings. */
	totals: {currency: string; moneyIn: string; moneyOut: string}[];
	/** The IBANs the rows name; empty when the file names no account. */
	accounts: string[];
};

/** Imported accounts an owner may hold; a drop that would make more is `account_limit_reached`. */
export const BANK_IMPORT_MAX_IMPORTED_ACCOUNTS = 100;

/** Layout proposals (model calls) an owner may start in 24 hours, whatever their outcome; more are `mapper_limit_reached`. */
export const BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY = 5;

/**
 * `POST /bank-imports/layout-proposals` (201): one file, multipart field `files`, and optionally `bankId`,
 * as `POST /bank-imports` takes it; the confirmed layout keeps it. The file's columns as the model worked them out, read
 * through the whole file. Confirm it within an hour, or reject it.
 */
export type BankImportLayoutProposal = {
	id: string;
	expiresAt: string;
	/** The bank the model took the file to be from, at most 60 characters; null when it could not tell. */
	bankName: string | null;
	/** The owner's own banks, as in `BankImportBanks`. */
	banks: string[];
	/** The file states no currency: the owner picks one; the preview uses `defaultCurrency` until then. */
	currencyNeeded: boolean;
	/** The owner's base currency, else EUR. */
	defaultCurrency: string;
	mapping: BankImportLayoutMapping;
	/** Names this reading of the file, for its confirmation: a correction gives another one. */
	version: string;
	/** Every column the mapping can use, in the file's order. */
	fileColumns: BankImportFileColumn[];
	/** One date as written and as read: the one in `dateCheck` when that is set. */
	dateExample: BankImportDateExample;
	/** When every date reads day first as well as month first: one date as written and as read, for the owner to check. */
	dateCheck: {written: string; date: string} | null;
	/**
	 * When no line break follows the file's last line, which a file that lost its end shows too, what the owner should
	 * check: `lastLine` when that line isn't read as a transaction, `lastAmount` when it is and ends in its amount or
	 * balance. Null otherwise.
	 */
	endCheck: 'lastLine' | 'lastAmount' | null;
	preview: BankImportLayoutPreview;
};

/** A column of a correction, as `BankImportLayoutColumn` names it; a `header` sent with it is ignored. */
type BankImportLayoutCorrectionColumn = Omit<BankImportLayoutColumn, 'header'>;

/**
 * `POST /bank-imports/layout-proposals/:proposalId/correct` (200): the proposal's own file again, multipart field
 * `files`, and the multipart field `mapping`, this shape as JSON. It says which column holds what and how amounts and
 * dates are written, as `BankImportLayoutMapping` does, so a proposal's mapping can be sent back changed. A column holds
 * one field, except that `pending` may share a date's column and `counterparty` may share `description`'s; each field takes one column, except `description`, and
 * `counterparty` and `counterpartyAccount` with one column per direction (`onlyFor`). The fields `amount` names are
 * required, and so is `date`. Answered with `BankImportCorrectedLayoutProposal`; refused with 400 when a column is used
 * twice, a field is missing, or a date or amount of the file does not read. No model call is made and the day's
 * proposals are not counted. The proposal keeps its expiry, and confirming it saves the corrected layout.
 */
export type CorrectBankImportLayoutProposalRequest = Omit<BankImportLayoutMapping, 'columns'> & {
	columns: BankImportLayoutCorrectionColumn[];
};
const MAX_CORRECTION_COLUMNS = 200;
export const correctBankImportLayoutProposalRequestSchema = z.object({
	columns: z
		.array(
			z.object({
				field: z.enum(BANK_IMPORT_LAYOUT_FIELDS),
				column: z.int().min(1).max(MAX_CORRECTION_COLUMNS),
				onlyFor: z.enum(['moneyIn', 'moneyOut']).optional(),
			}),
		)
		.max(MAX_CORRECTION_COLUMNS * 2),
	amount: z.enum(['signed', 'positiveOut', 'direction', 'debitCredit']),
	direction: z.object({moneyOut: z.string(), moneyIn: z.string()}).nullable(),
	balance: z.enum(['after', 'before']).nullable(),
	accountLine: z.int().min(1).nullable(),
	dateFormat: z.enum(BANK_IMPORT_DATE_FORMATS),
}) satisfies z.ZodType<CorrectBankImportLayoutProposalRequest>;

/**
 * The proposal's file read with the corrected columns: what `BankImportLayoutProposal` holds, except the bank name, the
 * owner's banks and the file's columns, which a correction doesn't change.
 */
export type BankImportCorrectedLayoutProposal = Omit<BankImportLayoutProposal, 'bankName' | 'banks' | 'fileColumns'>;

/** `POST /bank-imports/layout-proposals/:proposalId/confirm`, answered with the saved `BankImportLayout` (201). */
export const confirmBankImportLayoutProposalRequestSchema = z.object({
	/** 1 to 60 characters as sent, and still at least one once control characters are spaces and spacing is cut and collapsed. */
	bankName: characterText(1, 60)
		.pipe(bankNameText(60))
		.refine((name) => name.length <= 60, 'Must contain 1 to 60 characters.'),
	/** Required when the proposal's `currencyNeeded`; otherwise left out. */
	currency: z
		.string()
		.regex(/^[A-Z]{3}$/)
		.optional(),
	/** The proposal's `version` the owner checked; another one stored by now is `preview_changed`. Without it the stored one is saved. */
	version: z.string().max(64).optional(),
});
export type ConfirmBankImportLayoutProposalRequest = z.output<typeof confirmBankImportLayoutProposalRequestSchema>;

/**
 * The currencies offered for a file that states none: EUR plus every currency with rates, from the ECB or from
 * Frankfurter, also ones the ECB no longer publishes, so an old statement's amounts convert for the days they were
 * published.
 */
export const BANK_IMPORT_CURRENCIES: readonly string[] = [
	...new Set(['EUR', ...Object.keys(ECB_CURRENCIES), ...FRANKFURTER_CURRENCIES]),
].sort();

/**
 * A layout the owner confirmed: every later drop of theirs is tried with it after Wisp's own readers. Each item of
 * `GET /bank-imports/layouts`, newest first; `DELETE /bank-imports/layouts/:layoutId` removes one and leaves what it
 * imported.
 */
export type BankImportLayout = {
	id: string;
	bankName: string;
	createdAt: string;
};

/**
 * `GET /bank-imports/layout-proposals/:proposalId/banks`: the owner's own banks, to name the proposal's layout after
 * without typing one: their connected or once-connected banks, the banks their imported-files accounts record by name
 * (kept from a removed connection or from earlier imports) and their saved layouts'; only those its confirmation
 * accepts. Each bank once, ignoring case and spacing, sorted.
 */
export type BankImportBanks = {banks: string[]};

/** How Wisp names the bank of an account whose bank it doesn't know. */
export const UNKNOWN_BANK = 'Unknown bank';

/** A bank name as Wisp shows and keeps it: trimmed, with single spaces. */
export function bankNameSpelling(name: string): string {
	return name.trim().replace(/\s+/g, ' ');
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;

/** A bank's name of 1 to `max` characters once control characters are spaces and spacing is cut and collapsed. */
export function bankNameText(max: number) {
	return z
		.string()
		.overwrite((name) => bankNameSpelling(name.replace(CONTROL_CHARACTERS, ' ')))
		.pipe(characterText(1, max));
}

const lowerCased = (name: string) => bankNameSpelling(name).toLowerCase();

/** A renamed bank: what the bank list called it before, what it calls it now, and what the bank calls itself. */
const RENAMED_BANKS = [
	{listedBefore: 'Santander Bank Polska', listed: 'Erste Bank Polska (Santander)', ownName: 'Erste Bank Polska'},
] as const;

const KEYS_LISTED_BEFORE = new Map(
	RENAMED_BANKS.map(({listed, listedBefore}) => [lowerCased(listed), lowerCased(listedBefore)]),
);

/**
 * How bank names compare where the name decides which account data belongs to: ignoring case and spacing. A bank the
 * list renamed keeps the key of its earlier list name, which saved accounts hold; the bank's own new name has its own
 * key, because an owner may hold an account under each.
 */
export function bankNameKey(name: string): string {
	const key = lowerCased(name);
	return KEYS_LISTED_BEFORE.get(key) ?? key;
}

const SHOWN_NAMES = new Map(
	RENAMED_BANKS.flatMap((bank) => {
		const names = Object.values(bank);
		return names.map((name) => [lowerCased(name), names] as const);
	}),
);

/** Every name the same bank is shown and searched by. Never decides which account data belongs to: see `bankNameKey`. */
export function shownBankNames(name: string): readonly string[] {
	return SHOWN_NAMES.get(lowerCased(name)) ?? [bankNameSpelling(name)];
}

/** Whether two names show the same bank: its logo, steps and website. Never decides where account data goes. */
export function showsSameBank(left: string, right: string): boolean {
	return shownBankNames(left).some((name) => lowerCased(name) === lowerCased(right));
}

export const BANK_IMPORT_NOTHING_IMPORTED = 'Nothing was imported.';

const {MAX_FILE_BYTES, MAX_FILES_PER_DROP, MAX_DROP_BYTES, MAX_ARCHIVE_ENTRIES, MAX_ROWS_PER_DROP} =
	BANK_IMPORT_DROP_LIMITS;

const megabytes = (bytes: number) => `${bytes / (1024 * 1024)} MB`;

const REFUSAL_COPY: Record<Exclude<BankImportErrorCode, 'layout_not_recognized' | 'too_many_files'>, ErrorCopy> = {
	unsupported_format: {
		title: "Can't read this file",
		description:
			"It isn't a statement format that can be imported. Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead.",
	},
	layout_unknown: {
		title: 'This file is new to Wisp',
		description: 'Try another export format from your bank, such as CAMT.053 or MT940.',
	},
	mapper_unavailable: {
		title: "Can't work out columns right now",
		description: `Try again in a moment. Each try counts towards the ${BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY} allowed in 24 hours.`,
	},
	mapper_limit_reached: {
		title: `You've reached the limit of ${BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY} tries in 24 hours`,
		description: "Every try counts, also one that didn't work or that you cancelled.",
	},
	layout_not_mappable: {
		title: "Couldn't work out this file's columns",
		description: 'Try another export format from your bank, such as CAMT.053 or MT940.',
	},
	several_accounts: {
		title: 'This file holds several accounts',
		description: 'Export one account at a time and import each file on its own.',
	},
	layout_proposal_expired: {
		title: 'This preview has expired',
		description: 'Work out the columns again to import this file.',
	},
	layout_limit_reached: {
		title: "You've added 50 kinds of files",
		description: 'Remove one under "Which files can Wisp read?" before you add another.',
	},
	account_limit_reached: {
		title: `Couldn't add more than ${BANK_IMPORT_MAX_IMPORTED_ACCOUNTS} imported accounts`,
		description: "That's the most you can have. Delete accounts you no longer need on Accounts, then import again.",
	},
	legacy_xls_not_supported: {
		title: "Can't open this file",
		description:
			"It is protected with a password, was made with a very old version of Excel or isn't an Excel file. Download the statement as CAMT.053, MT940, CSV or an Excel .xlsx file instead.",
	},
	pdf_not_supported: {
		title: "PDF statements can't be read yet",
		description:
			'Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead.',
	},
	file_too_large: {
		title: 'This file is too large',
		description: `A file can be at most ${megabytes(MAX_FILE_BYTES)}. Export shorter periods and import them together.`,
	},
	drop_too_large: {
		title: 'These files are too large together',
		description: `One import can be at most ${megabytes(MAX_DROP_BYTES)}. Import them in smaller batches.`,
	},
	archive_too_large: {
		title: 'This file is too large',
		description: 'Export shorter periods and import them together.',
	},
	too_many_rows: {
		title: 'Too many transactions at once',
		description: `One import can hold ${MAX_ROWS_PER_DROP.toLocaleString('en')} transactions. Export shorter periods and import them one after another.`,
	},
	parse_failed: {
		title: "Couldn't read this file",
		description: 'It may be incomplete or protected with a password. Download it again from your bank.',
	},
	parse_timeout: {
		title: 'Reading this file took too long',
		description: 'Export a shorter period and try again.',
	},
	account_busy: {
		title: 'This bank is syncing right now',
		description: 'Try again in a moment.',
	},
	target_account_mismatch: {
		title: 'This file belongs to a different account',
		description: "Its account or currency doesn't match the one chosen.",
	},
	account_bank_conflict: {
		title: "This account number belongs to another bank's statements",
		description:
			"Another bank's statements already use this account number, so the two accounts can't be told apart.",
	},
	multiple_bank_connections: {
		title: 'These files belong to more than one bank',
		description: "Import each bank's files separately.",
	},
	import_busy: {
		title: 'Wisp is busy right now',
		description: 'Try again in a moment.',
	},
	ambiguous_target_account: {
		title: 'This file fits more than one account',
		description: 'More than one of your accounts has the account number this file names.',
	},
	target_account_unconfirmed: {
		title: "This file's account couldn't be confirmed",
		description: 'Few of its transactions match the account it would go to.',
	},
};

/** `bank` names the bank whose export a `layout_not_recognized` file looked like, when one is known. */
export function bankImportRefusalCopy(
	refusal: Pick<BankImportError, 'code' | 'file'>,
	bank: string | null = null,
): ErrorCopy {
	if (refusal.code === 'layout_not_recognized')
		return {
			title: `This file doesn't look the way ${bank ? `${bank}'s` : "your bank's"} exports usually do`,
			description: 'Try exporting it again, or use CAMT.053 or MT940 if your bank offers them.',
		};
	if (refusal.code === 'too_many_files')
		return refusal.file === null
			? {
					title: 'Too many files at once',
					description: `One import can hold ${MAX_FILES_PER_DROP} files. Import them in smaller batches.`,
				}
			: {
					title: 'This zip file holds too many statements',
					description: `One zip file can hold ${MAX_ARCHIVE_ENTRIES} statements. Split it into smaller ones.`,
				};
	return REFUSAL_COPY[refusal.code];
}

/** `BankImportError.message`: the refusal's title and description as one text. */
export function bankImportRefusalMessage(refusal: Pick<BankImportError, 'code' | 'file'>): string {
	return `${errorMessage(bankImportRefusalCopy(refusal))} ${BANK_IMPORT_NOTHING_IMPORTED}`;
}

/**
 * Why a request about an import, its rows or its upload was refused: the import or a row of it isn't the owner's
 * (`import_not_found`, `row_not_found`, 404), an account it writes to changed while it was saved (`import_not_saved`,
 * 409), a possible duplicate already has its answer (`row_answered`, 409) or one of several rows was already added
 * (`row_added`, 409), the answer names a transaction the row can't be (`not_a_candidate`, 400), or the upload was closed
 * while it waited (`upload_closed`, 400).
 */
export type BankImportRequestErrorCode =
	| 'import_not_found'
	| 'row_not_found'
	| 'import_not_saved'
	| 'row_answered'
	| 'row_added'
	| 'not_a_candidate'
	| 'upload_closed';

export const BANK_IMPORT_REQUEST_ERROR_COPY = {
	import_not_found: {
		title: "Couldn't find this import",
		description: 'It may already have been deleted.',
	},
} satisfies Partial<Record<BankImportRequestErrorCode, ErrorCopy>>;

export const BANK_IMPORT_REQUEST_ERROR_MESSAGES: Record<BankImportRequestErrorCode, string> = {
	...errorMessages(BANK_IMPORT_REQUEST_ERROR_COPY),
	row_not_found: "Couldn't find this row.",
	import_not_saved: "Couldn't save the import. Try again.",
	row_answered: 'You already answered this row.',
	row_added: 'You already added one of these rows.',
	not_a_candidate: 'Choose one of the transactions this row may be.',
	upload_closed: 'The upload was closed while it waited.',
};

/**
 * Why a layout preview, its correction or a saved layout was refused.
 * - Not found (404): `preview_not_found`, `layout_not_found`.
 * - The preview (409): Wisp hasn't worked out its columns yet (`preview_pending`), it was confirmed, rejected or failed
 *   (`preview_closed`), or its columns no longer make a layout Wisp can save (`preview_unusable`), or a
 *   correction changed them since the version its confirmation names (`preview_changed`).
 * - The correction (400): it was sent with another file (`other_file`), it names a column the file lacks (`column_not_in_file`) or one column twice (`column_used_twice`),
 *   both with `column`, it leaves out the date (`date_column_missing`), the amount (`amount_column_missing`), the
 *   amount or the direction (`direction_columns_missing`), money out or money in (`money_columns_missing`), the
 *   direction's words (`direction_words_missing`) or the balance's side (`balance_side_missing`), or the file's dates
 *   or amounts don't read with it (`layout_unreadable`).
 * - Confirming (400): the bank name is of a bank whose own exports Wisp reads already (`bank_name_reserved`, with
 *   `bank`), or the currency is missing (`currency_needed`).
 */
export const BANK_IMPORT_LAYOUT_ERROR_CODES = [
	'preview_not_found',
	'layout_not_found',
	'preview_pending',
	'preview_closed',
	'preview_unusable',
	'preview_changed',
	'other_file',
	'column_not_in_file',
	'column_used_twice',
	'date_column_missing',
	'amount_column_missing',
	'direction_columns_missing',
	'money_columns_missing',
	'direction_words_missing',
	'balance_side_missing',
	'layout_unreadable',
	'bank_name_reserved',
	'currency_needed',
] as const;
export type BankImportLayoutErrorCode = (typeof BANK_IMPORT_LAYOUT_ERROR_CODES)[number];

export type BankImportLayoutError = ErrorResponse<BankImportLayoutErrorCode> & {column?: number; bank?: string};

export function bankImportLayoutErrorMessage({
	code,
	column,
	bank,
}: Pick<BankImportLayoutError, 'code' | 'column' | 'bank'>): string {
	switch (code) {
		case 'preview_not_found':
			return "Couldn't find this preview.";
		case 'layout_not_found':
			return "Couldn't find these columns.";
		case 'preview_pending':
			return "This file's columns aren't worked out yet.";
		case 'preview_closed':
			return 'This preview is no longer open.';
		case 'preview_unusable':
			return "Can't use this preview any more. Work out the columns again.";
		case 'preview_changed':
			return 'These columns were changed in the meantime. Check the transactions again.';
		case 'other_file':
			return 'Choose the file these columns were worked out for.';
		case 'column_not_in_file':
			return `This file has no column ${column}.`;
		case 'column_used_twice':
			return `Column ${column} is chosen twice. Choose one thing for each column.`;
		case 'date_column_missing':
			return 'Choose the column with the date.';
		case 'amount_column_missing':
			return 'Choose the column with the amount.';
		case 'direction_columns_missing':
			return 'Choose the amount column and the column that says whether money went out or came in.';
		case 'money_columns_missing':
			return 'Choose the money out and money in columns.';
		case 'direction_words_missing':
			return 'Enter the words that mean money out and money in.';
		case 'balance_side_missing':
			return 'Choose whether the balance is the one after or before each row.';
		case 'layout_unreadable':
			return "Some dates or amounts don't read with these columns. Check the date and amount columns and how dates are written.";
		case 'bank_name_reserved':
			return `${bank}'s own exports already import into your ${bank} accounts. Name this bank differently.`;
		case 'currency_needed':
			return 'Choose the currency of this file.';
	}
}
