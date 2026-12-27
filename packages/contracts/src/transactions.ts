import {z} from 'zod';

import {
	BANK_TRANSACTION_CATEGORIES,
	BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
	type BankTransactionCategory,
} from './categories.js';
import {type ReportScope, type ReportScopeQuery, reportScopeQuerySchema} from './dashboard.js';
import {type ErrorCopy, type ErrorResponse, errorMessages} from './errors.js';
import {MERCHANT_GROUP_ID_PATTERN} from './merchants.js';
import {queryDecoded, queryNumber} from './query.js';
import {calendarDate, characterText, nullAsMissing} from './request-fields.js';
import {RECURRING_SERIES_KEY_PATTERN, type RecurringCadence, type RecurringSeriesStatus} from './recurring.js';
import type {Tag} from './tags.js';

/** `GET /bank-transactions/:id/recurring`; null when the payment has no visible detected series. */
export type BankTransactionRecurring = {
	key: string;
	cadence: RecurringCadence;
	status: RecurringSeriesStatus;
	nextExpectedDate: string;
	/** The newest three series payments in ledger order, with their original signed amounts. */
	payments: Array<Pick<BankTransaction, 'id' | 'transactionDate' | 'bookingDate' | 'amount' | 'currency'>>;
};

export const BANK_TRANSACTION_DIRECTIONS = ['INCOME', 'EXPENSE'] as const;
export type BankTransactionDirection = (typeof BANK_TRANSACTION_DIRECTIONS)[number];

/** The stored direction code: every row is a credit or a debit (ISO 20022 `CdtDbtInd`). */
export const CREDIT_DEBIT_INDICATORS = ['CRDT', 'DBIT'] as const;
export type CreditDebitIndicator = (typeof CREDIT_DEBIT_INDICATORS)[number];

export const BANK_TRANSACTION_TYPES = [
	'CARD_PAYMENT',
	'TRANSFER',
	'DIRECT_DEBIT',
	'CASH_WITHDRAWAL',
	'FEE',
	'INTEREST',
	'SALARY',
	'REFUND',
	'OTHER',
] as const;
export type BankTransactionType = (typeof BANK_TRANSACTION_TYPES)[number];

export const BANK_TRANSACTION_CATEGORIZATION_STATUSES = [
	'PENDING',
	'PROCESSING',
	'COMPLETED',
	'FAILED',
	'SKIPPED',
	'NOT_APPLICABLE',
] as const;
export type BankTransactionCategorizationStatus = (typeof BANK_TRANSACTION_CATEGORIZATION_STATUSES)[number];

/**
 * `HISTORY` rows took the owner's manual category for the same merchant because the owner selected them in a correction
 * preview.
 */
export const BANK_TRANSACTION_CATEGORIZATION_SOURCES = ['AI', 'HISTORY', 'MANUAL'] as const;
export type BankTransactionCategorizationSource = (typeof BANK_TRANSACTION_CATEGORIZATION_SOURCES)[number];

export const BANK_TRANSACTION_FINANCIAL_EVENT_TYPES = ['CURRENCY_EXCHANGE'] as const;
export type BankTransactionFinancialEventType = (typeof BANK_TRANSACTION_FINANCIAL_EVENT_TYPES)[number];

export const BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES = ['RULE'] as const;
export type BankTransactionFinancialEventSource = (typeof BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES)[number];

/** How a row counts in cash flow. */
export const BANK_TRANSACTION_CASH_FLOW_TREATMENTS = ['INCOME', 'EXPENSE', 'INTERNAL'] as const;
export type BankTransactionCashFlowTreatment = (typeof BANK_TRANSACTION_CASH_FLOW_TREATMENTS)[number];

export const OWN_TRANSFER_EVIDENCE = ['IBAN', 'NAME', 'DESCRIPTION', 'MANUAL'] as const;
export type OwnTransferEvidence = (typeof OWN_TRANSFER_EVIDENCE)[number];

export const OWN_TRANSFER_OVERRIDES = ['MARKED', 'UNMARKED'] as const;
export type OwnTransferOverride = (typeof OWN_TRANSFER_OVERRIDES)[number];

/**
 * `ECB` and `FRANKFURTER` are conversions at daily rates: `ECB` at the ECB's only, `FRANKFURTER` when at least one of
 * the rates came from Frankfurter, for a currency the ECB never published or has stopped.
 */
export const BANK_TRANSACTION_BASE_AMOUNT_METHODS = ['SAME', 'INSTRUCTED', 'ECB', 'FRANKFURTER'] as const;
export type BankTransactionBaseAmountMethod = (typeof BANK_TRANSACTION_BASE_AMOUNT_METHODS)[number];

/** Filter-only value: transactions recognized as transfers between the owner's own accounts. */
export const BANK_TRANSACTION_OWN_TRANSFER_FILTER = 'OWN_TRANSFER' as const;

export const BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES = [
	...BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
] as const;
export type BankTransactionFinancialEventFilterValue = (typeof BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES)[number];

/**
 * List and summary cash flows. Unlike the per-row treatment, refunds count as (negative) spending and payments to
 * other people count as spending. `CURRENCY_EXCHANGE` and `OWN_TRANSFER` narrow `INTERNAL`; `LEFT_OUT` lists the rows
 * the owner left out of totals, which count in none.
 */
export const BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES = [
	'SPENDING',
	'INCOME',
	'INTERNAL',
	'CURRENCY_EXCHANGE',
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
	'LEFT_OUT',
] as const;
export type BankTransactionCashFlowFilterValue = (typeof BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES)[number];

export const BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES = ['PRESENT', 'MISSING'] as const;

/** Categorization states a list can be filtered by: failed, or still waiting to be categorized. */
export const BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES = ['FAILED', 'CATEGORIZING'] as const;
export type BankTransactionCategoryStatusFilterValue = (typeof BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES)[number];

export const BANK_TRANSACTION_SORT_FIELDS = ['date', 'amount', 'category', 'source'] as const;
export type BankTransactionSortField = (typeof BANK_TRANSACTION_SORT_FIELDS)[number];

export const SORT_ORDERS = ['ASC', 'DESC'] as const;

/** Page sizes the transaction list accepts. */
export const BANK_TRANSACTION_PAGE_SIZE_OPTIONS = [5, 10, 20, 30, 40, 50, 100] as const;
export const BANK_TRANSACTION_SEARCH_MAX_LENGTH = 1000;

/** The other leg of an own transfer or currency exchange. */
export type BankTransactionCounterpart = {
	id: string;
	bankAccountId: string;
	bankName: string;
	bankAccountName: string | null;
	bankAccountAlias: string | null;
	bankAccountDetails: string | null;
	bankAccountType: string | null;
	amount: string;
	currency: string;
	bookingDate: string | null;
};

export type BankTransactionOwnTransfer = {
	evidence: OwnTransferEvidence;
	/** The other leg, or null when no matching transaction is in the connected accounts. */
	counterpart: BankTransactionCounterpart | null;
};

/** `GET /bank-transactions/:id`, and each row of the list. */
export type BankTransaction = {
	id: string;
	/** The day the payment happened, which the list, its filter and every total date it by: the transaction date, else the booking date, else the value date. */
	date: string | null;
	transactionDate: string | null;
	/** When the bank sent none: null in transaction replies, the date Wisp filled in for category previews and recurring payments. */
	bookingDate: string | null;
	valueDate: string | null;
	description: string | null;
	displayDescription: string;
	/** Path of the merchant's logo image, null when no confirmed logo exists. */
	merchantLogoUrl: string | null;
	/** The merchant group the row counts toward; null for own transfers, currency exchanges and rows without a merchant. */
	merchantGroupId: string | null;
	counterpartyName: string | null;
	amount: string;
	currency: string;
	creditDebitIndicator: CreditDebitIndicator;
	direction: BankTransactionDirection;
	transactionType: BankTransactionType;
	transactionStatus: string | null;
	category: BankTransactionCategory | null;
	categoryStatus: BankTransactionCategorizationStatus;
	categorySource: BankTransactionCategorizationSource | null;
	/**
	 * `YYYY-MM-DD`: the row has no category yet, is past its owner's AI allowance and waits to be categorized from
	 * this day. Null when it is not waiting.
	 */
	categoryWaitingUntil: string | null;
	financialEventType: BankTransactionFinancialEventType | null;
	financialEventSource: BankTransactionFinancialEventSource | null;
	financialEventRuleVersion: string | null;
	cashFlowTreatment: BankTransactionCashFlowTreatment;
	ownTransfer: BankTransactionOwnTransfer | null;
	ownTransferOverride: OwnTransferOverride | null;
	/** The other leg of a currency exchange, or null when it is not one or the legs could not be matched. */
	currencyExchangeCounterpart: BankTransactionCounterpart | null;
	/** The owner left the row out of totals: it stays in the list and in balances, and counts in no total. */
	leftOutOfTotals: boolean;
	/** The owner's own note; null when there is none. */
	note: string | null;
	/** The owner's tags on the row, by name. */
	tags: Tag[];
	categoryConfidence: string | null;
	/**
	 * For a row the AI could not place (`NEEDS_REVIEW`): the categories it most likely belongs to, most likely first, at most
	 * three. Empty for every other row.
	 */
	categorySuggestions: BankTransactionCategory[];
	providerTransactionDescription: string | null;
	merchantCategoryCode: string | null;
	remittanceInformation: string | null;
	balanceAfterAmount: string | null;
	balanceAfterCurrency: string | null;
	instructedAmount: string | null;
	instructedCurrency: string | null;
	exchangeRate: string | null;
	exchangeRateUnitCurrency: string | null;
	exchangeRateType: string | null;
	/** The amount in the owner's base currency, to the cent; null while unconverted. */
	amountInBaseCurrency: string | null;
	/** How the base-currency amount was derived; null while unconverted. */
	baseAmountMethod: BankTransactionBaseAmountMethod | null;
	/** The day of the rate used when `baseAmountMethod` is `ECB` or `FRANKFURTER`; the older one when two were combined. */
	baseAmountRateDate: string | null;
	referenceNumber: string | null;
	referenceNumberScheme: string | null;
	/** The owner's bank account the row was booked on, as `GET /bank-connections` lists it. */
	bankAccountId: string;
	bankName: string;
	bankCountry: string;
	bankAccountName: string | null;
	bankAccountAlias: string | null;
	bankAccountDetails: string | null;
	/** `cashAccountType` in `GET /bank-connections`. */
	bankAccountType: string | null;
	/** The row's account is hidden: the row stays in the list and counts in no total. */
	bankAccountHidden: boolean;
};

/** `GET /bank-transactions`. */
export type BankTransactionsResponse = {
	transactions: BankTransaction[];
	total: number;
};

/** A bound of the list's amount filter: a non-negative decimal with at most two places. */
export const BANK_TRANSACTION_AMOUNT_FILTER_PATTERN = '^\\d{1,12}(\\.\\d{1,2})?$';

/** The kinds of internal movement: a filter of `INTERNAL` lists the rows of each. */
export const BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS = [
	'CURRENCY_EXCHANGE',
	BANK_TRANSACTION_OWN_TRANSFER_FILTER,
] as const satisfies readonly BankTransactionCashFlowFilterValue[];
export type BankTransactionInternalMovementKind = (typeof BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS)[number];

const DATE_SORT_FIELD_OLDER_CLIENTS_SEND = 'bookingDate';
/** Text of at most `max` characters, named `name` in the refusal; a character written with two UTF-16 units, or with a variation selector, counts once. */
export const limitedText = (name: string, max: number) =>
	characterText(0, max, `${name} must contain at most ${max} characters.`);

/** Search text of at most `max` characters, counted as {@link limitedText} counts them. */
export const searchText = (max: number) => limitedText('Search', max);
const dateRange = z.object({from: calendarDate().optional(), to: calendarDate().optional()});
const amountBound = z.string().regex(new RegExp(BANK_TRANSACTION_AMOUNT_FILTER_PATTERN));

/** The list's filters as JSON. Sent as `filter[...]` query parameters, they are read by {@link bankTransactionFilterQuerySchema}. */
export const bankTransactionFilterSchema = z.object({
	/** By `date`, both ends included. */
	date: dateRange.optional(),
	/** Older clients' name for `date`. */
	bookingDate: dateRange.optional(),
	bankAccountIds: z.array(z.uuidv4()).optional(),
	/** Only the rows of one import of the owner's; those bank sync took over since are no longer its rows. */
	bankImportId: z.uuidv4().optional(),
	/** Matches the description, counterparty, remittance information and note; text that reads as an amount (`12.50`, `-12,5`, `€12`) also matches the amount exactly, in its own currency or the reporting currency, in or out; text that names a day (`searchedDay`) also matches that `date`, in every year when it names none. */
	search: searchText(BANK_TRANSACTION_SEARCH_MAX_LENGTH).optional(),
	categories: z.array(z.enum(BANK_TRANSACTION_CATEGORY_FILTER_VALUES)).optional(),
	categorySources: z.array(z.enum(BANK_TRANSACTION_CATEGORIZATION_SOURCES)).optional(),
	/** Older links' name for the activity part of `cashFlows`. */
	financialEventTypes: z.array(z.enum(BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES)).optional(),
	cashFlows: z.array(z.enum(BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES)).optional(),
	baseAmount: z.enum(BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES).optional(),
	/**
	 * By the size of the amount in the owner's reporting currency, whichever way the money went, both ends included.
	 * Decimal strings with at most two places (`BANK_TRANSACTION_AMOUNT_FILTER_PATTERN`). A row with no amount in that
	 * currency never matches.
	 */
	amount: z
		.object({min: amountBound.optional(), max: amountBound.optional()})
		.refine(({min, max}) => min === undefined || max === undefined || Number(min) <= Number(max), {
			message: 'max must not be below min',
			path: ['max'],
		})
		.optional(),
	categoryStatuses: z.array(z.enum(BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES)).optional(),
	/** Only the payments of one detected recurring series. */
	recurringSeriesKey: z.string().regex(new RegExp(RECURRING_SERIES_KEY_PATTERN)).optional(),
	/** Only the rows of one merchant group (see `MERCHANT_GROUP_ID_PATTERN`). */
	merchantGroup: z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN)).optional(),
	/** Only the rows of one income source, by its breakdown part's `key`. */
	incomeSource: limitedText('Income source', BANK_TRANSACTION_SEARCH_MAX_LENGTH).optional(),
	/** Only the rows review counts count as `uncategorized`. */
	uncategorized: z.literal(true).optional(),
	/** Older links' name for `uncategorized`. */
	needsAttention: z.literal(true).optional(),
	/** Only the rows review counts count as `waiting`. */
	waiting: z.literal(true).optional(),
	/** Only the rows carrying any of these tags. */
	tagIds: z.array(z.uuidv4()).optional(),
});
export type BankTransactionFilter = z.output<typeof bankTransactionFilterSchema>;

/** The list's filters as `filter[...]` query parameters send them. */
export const bankTransactionFilterQuerySchema = queryDecoded(bankTransactionFilterSchema);

/** `GET /bank-transactions/totals` query: the list's filters without sort or pagination. */
export const bankTransactionTotalsQuerySchema = z.object({filter: bankTransactionFilterQuerySchema.optional()});
export type BankTransactionTotalsQuery = z.output<typeof bankTransactionTotalsQuerySchema>;

/** `GET /bank-transactions` query, sent as bracketed parameters (`pagination[pageIndex]`, `sort[by]`, ...). */
export const bankTransactionsQuerySchema = bankTransactionTotalsQuerySchema.extend({
	pagination: z
		.object({
			pageIndex: queryNumber(z.int().min(0)).optional(),
			pageSize: queryNumber(z.literal(BANK_TRANSACTION_PAGE_SIZE_OPTIONS)).optional(),
		})
		.optional(),
	sort: z
		.object({
			/** Older clients send `bookingDate` for `date`. */
			by: z.preprocess(
				(by) => (by === DATE_SORT_FIELD_OLDER_CLIENTS_SEND ? 'date' : by),
				z.enum(BANK_TRANSACTION_SORT_FIELDS),
			),
			order: z.enum(SORT_ORDERS),
		})
		.optional(),
});
export type BankTransactionsQuery = z.output<typeof bankTransactionsQuerySchema>;

/**
 * `GET /bank-transactions` query with a scope: the filtered rows of the scope's accounts through its last counted day,
 * none when nothing in the filter's dates is counted. When the scope carries a period, the rows are of its days, and a
 * `filter[date]` narrows them further.
 */
export type ScopableBankTransactionsQuery = BankTransactionsQuery & {
	scope?: ReportScopeQuery;
	/** The client's local date; required with a scope. */
	asOf?: string;
};

/** `GET /bank-transactions` with a scope. */
export type ScopedBankTransactionsResponse = BankTransactionsResponse & {scope: ReportScope};

/** `GET /bank-transactions/:id/category-impact` query. */
export type BankTransactionCategoryImpactQuery = {category: BankTransactionCategory};

/** One of the owner's other rows that a category correction would change. */
export type BankTransactionCategoryImpactTransaction = Pick<
	BankTransaction,
	| 'id'
	| 'date'
	| 'transactionDate'
	| 'bookingDate'
	| 'displayDescription'
	| 'amount'
	| 'currency'
	| 'amountInBaseCurrency'
	| 'category'
	| 'categoryStatus'
	| 'categorySource'
	| 'leftOutOfTotals'
	| 'bankAccountHidden'
>;

export const MANUAL_CATEGORY_FOLLOW_UP_ACTIONS = ['APPLY', 'RECHECK'] as const;
export type ManualCategoryFollowUpAction = (typeof MANUAL_CATEGORY_FOLLOW_UP_ACTIONS)[number];

/** `GET /bank-transactions/:id/category-impact`. */
export type BankTransactionCategoryImpact = {
	/**
	 * `APPLY` sets `category` on every listed row; `RECHECK` sends them back to AI categorization because the owner's
	 * choices for this merchant disagree or none is left. `null` when the correction changes no other row.
	 */
	action: ManualCategoryFollowUpAction | null;
	/** The category `APPLY` sets; `null` for `RECHECK`. */
	category: BankTransactionCategory | null;
	/** The affected rows, newest first by transaction date (then booking date), capped at 500. */
	transactions: BankTransactionCategoryImpactTransaction[];
	/** Every affected row, including any past the cap. */
	total: number;
};

/** How long the owner's newest correction can be undone. */
export const BANK_TRANSACTION_UNDO_WINDOW_MS = 60 * 60 * 1000;

/**
 * In the answer of a correction that can be undone: send `undoId` to `POST /bank-transactions/undo/:undoId` before
 * `undoableUntil` (ISO 8601) to take the whole correction back. Both absent when the request changed nothing and nothing
 * is left to change; present while follow-ups wait for a retry, even when no transaction changed yet. Only the owner's
 * newest correction can be undone.
 */
export type BankTransactionUndoReference = {undoId?: string; undoableUntil?: string};

/**
 * In the body of a correction that can be undone: an id the client makes for one save and sends again with every retry
 * of it. A repeat changes nothing and answers with the first save's result, without the undo reference once that change
 * was undone, replaced or is past its hour. Remembered for a day after that hour. The same id with a different request
 * is refused (409, `save_id_reused`). Without one, every request is a new save.
 */
export type BankTransactionSaveReference = {saveId?: string};

/**
 * `POST /bank-transactions/undo/:undoId`: how many of the transactions the correction changed are back to what they were,
 * and how many were left alone because they changed or were removed since. Undoing again answers the same and changes
 * nothing.
 */
export type BankTransactionUndoResult = {restored: number; skipped: number};

/** Why one of the owner's own corrections can't be undone (410): a newer one took its place, or its hour has passed. */
export const BANK_TRANSACTION_UNDO_ERROR_CODES = ['undo_replaced', 'undo_expired'] as const;
export type BankTransactionUndoErrorCode = (typeof BANK_TRANSACTION_UNDO_ERROR_CODES)[number];
export type BankTransactionUndoError = ErrorResponse<BankTransactionUndoErrorCode>;

export const BANK_TRANSACTION_UNDO_ERROR_MESSAGES: Record<BankTransactionUndoErrorCode, string> = {
	undo_replaced: "You've made another change since, so this one can't be undone.",
	undo_expired: 'A change can be undone for one hour. That hour has passed.',
};

/** `PATCH /bank-transactions/:id/category` body; the response is {@link BankTransactionCategoryUpdateResult}. */
export type BankTransactionCategoryUpdate = {
	category: BankTransactionCategory;
	/** The category-impact rows the owner confirmed should follow the correction. */
	applyToTransactionIds?: string[];
} & BankTransactionSaveReference;

/**
 * `PATCH /bank-transactions/:id/category`: the row as it is now, and how many rows the save changed, the ones that
 * followed it included. Undoing also takes those back.
 */
export type BankTransactionCategoryUpdateResult = BankTransaction & {updated: number} & BankTransactionUndoReference;

/** Most picked rows one bulk action takes; a selection by the list's filter has no limit. */
export const BANK_TRANSACTION_BULK_MAX_IDS = 500;

/**
 * The rows a bulk action is for: the owner's picked `transactionIds` (at most `BANK_TRANSACTION_BULK_MAX_IDS`), or
 * every row the Transactions list's `filter` matches. A request sends exactly one; the API refuses both or neither (400).
 */
export type BankTransactionBulkSelection = {transactionIds?: string[]; filter?: BankTransactionFilter};

/** `POST /bank-transactions/bulk-category/preview` body: the owner's selected rows and the category picked for them. */
export type BankTransactionBulkCategoryPreviewRequest = BankTransactionBulkSelection & {
	category: BankTransactionCategory;
};

/** One of the owner's other rows from the selected rows' payees that changing all of them would change. */
export type BankTransactionBulkCategoryPreviewTransaction = BankTransactionCategoryImpactTransaction & {
	/** `APPLY` sets `appliedCategory`; `RECHECK` sends the row back to AI categorization (its payee's choices disagree). */
	action: ManualCategoryFollowUpAction;
	/** The category `APPLY` sets; `null` for `RECHECK`. */
	appliedCategory: BankTransactionCategory | null;
};

/** `POST /bank-transactions/bulk-category/preview`. */
export type BankTransactionBulkCategoryPreview = {
	/** The rows past the selection that `ALL` changes, newest first by transaction date (then booking date), capped at 500. */
	transactions: BankTransactionBulkCategoryPreviewTransaction[];
	/** Every such row, including any past the cap; `ALL` changes only the listed ones. */
	total: number;
	/** How many rows the selection holds: the ids sent, or the rows the filter matches now. */
	selected: number;
};

/** `SELECTED` changes only the selected rows; `ALL` also changes the rows the preview lists. */
export const BANK_TRANSACTION_BULK_CATEGORY_SCOPES = ['SELECTED', 'ALL'] as const;
export type BankTransactionBulkCategoryScope = (typeof BANK_TRANSACTION_BULK_CATEGORY_SCOPES)[number];

/** `PATCH /bank-transactions/bulk-category` body. */
export type BankTransactionBulkCategoryUpdate = BankTransactionBulkCategoryPreviewRequest & {
	scope: BankTransactionBulkCategoryScope;
} & BankTransactionSaveReference;

/**
 * `PATCH /bank-transactions/bulk-category`: how many rows the write changed, selected or following. A row that already
 * carries the category as the owner's choice is not.
 */
export type BankTransactionBulkCategoryResult = {updated: number} & BankTransactionUndoReference;

/** `PATCH /bank-transactions/:id/own-transfer` body; `null` clears the owner's override. */
export type BankTransactionOwnTransferUpdate = {override: OwnTransferOverride | null};

/** `PATCH /bank-transactions/:id/left-out-of-totals` body; the response is the updated {@link BankTransaction}. */
export type BankTransactionLeftOutOfTotalsUpdate = {leftOutOfTotals: boolean};

/** `PATCH /bank-transactions/bulk-left-out-of-totals` body: leaves the selected rows out of totals, or counts them again. */
export type BankTransactionBulkLeftOutOfTotalsUpdate = BankTransactionBulkSelection &
	BankTransactionLeftOutOfTotalsUpdate &
	BankTransactionSaveReference;

/** `PATCH /bank-transactions/bulk-left-out-of-totals`: how many selected rows the write changed; rows already so are not. */
export type BankTransactionBulkLeftOutOfTotalsResult = {updated: number} & BankTransactionUndoReference;

/** Longest note, in characters. */
export const BANK_TRANSACTION_NOTE_MAX_LENGTH = 1000;

/**
 * `PATCH /bank-transactions/:id/note` body; the response is the updated {@link BankTransaction}. The note is trimmed,
 * and an empty one or `null` removes it.
 */
export type BankTransactionNoteUpdate = {note: string | null};

/** Most tags one transaction carries. */
export const BANK_TRANSACTION_MAX_TAGS = 20;

/**
 * `PUT /bank-transactions/:id/tags` body: every tag the row carries from now on; the response is the updated
 * {@link BankTransaction}. A tag that is not the owner's refuses the request (404).
 */
export type BankTransactionTagsUpdate = {tagIds: string[]};

/** `PATCH /bank-transactions/bulk-tag` body: adds one of the owner's tags to the selected rows. */
export type BankTransactionBulkTagUpdate = BankTransactionBulkSelection & {
	tagId: string;
} & BankTransactionSaveReference;

/** `PATCH /bank-transactions/bulk-tag`: how many selected rows the write tagged; rows carrying the tag already are not. */
export type BankTransactionBulkTagResult = {updated: number} & BankTransactionUndoReference;

/** `GET /bank-transactions` reads `scope` and `asOf` beside {@link bankTransactionsQuerySchema}; `asOf` only with a scope. */
export const transactionsScopeQuerySchema = z
	.object({scope: reportScopeQuerySchema.optional(), asOf: z.unknown().optional()})
	.transform(({scope, asOf}, context): Pick<ScopableBankTransactionsQuery, 'scope' | 'asOf'> => {
		if (scope === undefined) return {};
		const day = calendarDate().safeParse(asOf);
		if (day.success) return {scope, asOf: day.data};
		for (const {message} of day.error.issues) context.addIssue({code: 'custom', path: ['asOf'], message});
		return z.NEVER;
	});

export const bankTransactionCategoryImpactQuerySchema = z.object({
	category: z.enum(BANK_TRANSACTION_CATEGORIES),
}) satisfies z.ZodType<BankTransactionCategoryImpactQuery>;

/** Most rows a category correction's follow-ups list and change. */
export const MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS = 500;

/** The categories an owner's correction can pass on to other rows: every category but `NEEDS_REVIEW`. */
export const REUSABLE_MANUAL_CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter(
	(category): category is Exclude<BankTransactionCategory, 'NEEDS_REVIEW'> => category !== 'NEEDS_REVIEW',
);

const saveReferenceFields = z.object({saveId: nullAsMissing(z.uuidv4())});

export const bankTransactionCategoryUpdateSchema = saveReferenceFields.extend({
	category: z.enum(BANK_TRANSACTION_CATEGORIES),
	applyToTransactionIds: nullAsMissing(z.array(z.uuidv4()).max(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS)),
}) satisfies z.ZodType<BankTransactionCategoryUpdate>;

const bulkSelectionFields = z.object({
	transactionIds: nullAsMissing(z.array(z.uuidv4()).min(1).max(BANK_TRANSACTION_BULK_MAX_IDS)),
	filter: nullAsMissing(bankTransactionFilterQuerySchema),
});

const withOneSelection = <T extends z.ZodType<BankTransactionBulkSelection>>(request: T) =>
	request.superRefine(({transactionIds, filter}, context) => {
		if ((transactionIds === undefined) === (filter === undefined))
			context.addIssue({
				code: 'custom',
				path: ['transactionIds'],
				message: 'Send either transactionIds or filter',
			});
	});

const bulkCategoryFields = bulkSelectionFields.extend({category: z.enum(REUSABLE_MANUAL_CATEGORIES)});

export const bankTransactionBulkCategoryPreviewRequestSchema = withOneSelection(
	bulkCategoryFields,
) satisfies z.ZodType<BankTransactionBulkCategoryPreviewRequest>;

export const bankTransactionBulkCategoryUpdateSchema = withOneSelection(
	bulkCategoryFields.extend({
		scope: z.enum(BANK_TRANSACTION_BULK_CATEGORY_SCOPES),
		...saveReferenceFields.shape,
	}),
) satisfies z.ZodType<BankTransactionBulkCategoryUpdate>;

export const bankTransactionOwnTransferUpdateSchema = z.object({
	override: z.enum(OWN_TRANSFER_OVERRIDES).nullable(),
}) satisfies z.ZodType<BankTransactionOwnTransferUpdate>;

export const bankTransactionLeftOutOfTotalsUpdateSchema = z.object({
	leftOutOfTotals: z.boolean(),
}) satisfies z.ZodType<BankTransactionLeftOutOfTotalsUpdate>;

export const bankTransactionBulkLeftOutOfTotalsUpdateSchema = withOneSelection(
	bulkSelectionFields.extend({...bankTransactionLeftOutOfTotalsUpdateSchema.shape, ...saveReferenceFields.shape}),
) satisfies z.ZodType<BankTransactionBulkLeftOutOfTotalsUpdate>;

export const bankTransactionNoteUpdateSchema = z.object({
	note: z
		.string()
		.trim()
		.pipe(characterText(0, BANK_TRANSACTION_NOTE_MAX_LENGTH))
		.transform((note) => note || null)
		.nullable(),
}) satisfies z.ZodType<BankTransactionNoteUpdate>;

export const bankTransactionTagsUpdateSchema = z.object({
	tagIds: z.array(z.uuidv4()).max(BANK_TRANSACTION_MAX_TAGS),
}) satisfies z.ZodType<BankTransactionTagsUpdate>;

export const bankTransactionBulkTagUpdateSchema = withOneSelection(
	bulkSelectionFields.extend({tagId: z.uuidv4(), ...saveReferenceFields.shape}),
) satisfies z.ZodType<BankTransactionBulkTagUpdate>;

/**
 * Why a transaction request was refused: a transaction, or the change to undo, isn't the owner's (404), or a `saveId`
 * came back with a different request (409).
 */
export type BankTransactionErrorCode = 'transaction_not_found' | 'change_not_found' | 'save_id_reused';

export const BANK_TRANSACTION_ERROR_COPY = {
	transaction_not_found: {
		title: "Couldn't find this transaction",
		description: 'It may have been removed, or it comes from an old link or list.',
	},
} satisfies Partial<Record<BankTransactionErrorCode, ErrorCopy>>;

export const BANK_TRANSACTION_ERROR_MESSAGES: Record<BankTransactionErrorCode, string> = {
	...errorMessages(BANK_TRANSACTION_ERROR_COPY),
	change_not_found: "Couldn't find this change.",
	save_id_reused: 'This saveId belongs to a different request. Send a new saveId with each new change.',
};
