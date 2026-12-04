import type {CreditDebitIndicator} from '@wisp/contracts';

/** Refusals a parser can reach on its own; the parent adds size, timeout and account refusals. */
export const PARSE_REFUSAL_CODES = [
	'unsupported_format',
	'legacy_xls_not_supported',
	'pdf_not_supported',
	'file_too_large',
	'archive_too_large',
	'too_many_files',
	'too_many_rows',
	'parse_failed',
	'layout_not_recognized',
	'layout_unknown',
	'layout_not_mappable',
	'several_accounts',
] as const;
export type ParseRefusalCode = (typeof PARSE_REFUSAL_CODES)[number];

export class ParseRefusal extends Error {
	constructor(
		readonly code: ParseRefusalCode,
		readonly layout: string | null = null,
	) {
		super(code);
		this.name = 'ParseRefusal';
	}
}

/**
 * One booked entry as the file states it. Amounts are decimal strings, signed (negative for a debit);
 * dates are `YYYY-MM-DD`.
 */
export type NormalizedRow = {
	bookingDate: string | null;
	valueDate: string | null;
	transactionDate: string | null;
	amount: string;
	creditDebitIndicator: CreditDebitIndicator;
	currency: string;
	balanceAfter: string | null;
	bankReference: string | null;
	counterpartyName: string | null;
	counterpartyIban: string | null;
	remittanceInformation: string | null;
	description: string | null;
	bankTransactionCode: string | null;
	bankTransactionSubCode: string | null;
	referenceNumber: string | null;
};

export const STATEMENT_FORMATS = ['camt053', 'mt940', 'abnAmroTxt', 'revolutCsv', 'revolutXlsx', 'csv', 'ofx'] as const;
export type StatementFormat = (typeof STATEMENT_FORMATS)[number];

/**
 * Banks whose files name no account; the owner's account at that bank is found by currency instead. A built-in
 * CSV layout whose files name no account (`NO_ACCOUNT_LAYOUT_BANKS`), and an owner's saved one under the bank name the
 * owner gave it, work the same way.
 */
export const STATEMENT_BANKS = ['Revolut'] as const;

export const FORMAT_BANKS: Partial<Record<StatementFormat, string>> = {
	abnAmroTxt: 'ABN AMRO',
	revolutCsv: 'Revolut',
	revolutXlsx: 'Revolut',
};

/** A balance a statement states: the decimal string as of the end of `date` (`YYYY-MM-DD`), signed. */
export type StatementBalance = {date: string; amount: string};

export const BIC = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
export const INSTITUTION_BIC = /^[A-Z]{6}[A-Z0-9]{2}$/;

/** The institution of a written BIC (`INSTITUTION_BIC`), so copies with and without a branch name one bank. */
export function institutionBic(bic: string | null): string | null {
	return bic && BIC.test(bic) ? bic.slice(0, 8) : null;
}

/** CAMT's other id has at most 34 characters; OFX's bank, branch and account ids together at most 55. */
export const MAX_ACCOUNT_OTHER_ID_LENGTH = 55;

export type NormalizedStatement = {
	format: StatementFormat;
	layout: string | null;
	accountIban: string | null;
	/** The account's other id (CAMT `Acct/Id/Othr/Id`, MT940 `:25:`) when it has no IBAN. */
	accountOtherId: string | null;
	bank: string | null;
	/**
	 * The institution BIC of the bank holding the account (`institutionBic` of CAMT `Acct/Svcr/FinInstnId/BIC` or
	 * `BICFI`, or of the MT940 header); null when the file states none.
	 */
	servicerBic: string | null;
	accountCurrency: string;
	sequenceNumber: string | null;
	entriesSkipped: number;
	/**
	 * The booked balance before the statement's first entry, as the file states it (CAMT `OPBD`/`PRCD`, MT940
	 * `:60F:`/`:60M:`); null when it states none.
	 */
	openingBalance: StatementBalance | null;
	/**
	 * The booked balance after the statement's last entry, as the file states it (CAMT `CLBD`, MT940 `:62F:`/`:62M:`,
	 * OFX `LEDGERBAL` dated on or after every entry); null when it states none.
	 */
	closingBalance: StatementBalance | null;
	rows: NormalizedRow[];
};

export type ParseResult = {
	files: number;
	formats: StatementFormat[];
	layouts: string[];
	statements: NormalizedStatement[];
};

export type ParseRunnerOutput = ({ok: true} & ParseResult) | {ok: false; code: ParseRefusalCode; layout?: string};
