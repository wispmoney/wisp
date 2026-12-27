import type {BankImportErrorCode, CreditDebitIndicator} from '@wisp/contracts';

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
] as const satisfies readonly BankImportErrorCode[];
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

export const STATEMENT_BANKS = ['Revolut'] as const;

export const FORMAT_BANKS: Partial<Record<StatementFormat, string>> = {
	abnAmroTxt: 'ABN AMRO',
	revolutCsv: 'Revolut',
	revolutXlsx: 'Revolut',
};

export type StatementBalance = {date: string; amount: string};

const BIC = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
export const INSTITUTION_BIC = /^[A-Z]{6}[A-Z0-9]{2}$/;

export function institutionBic(bic: string | null): string | null {
	return bic && BIC.test(bic) ? bic.slice(0, 8) : null;
}

/** CAMT.053: the other id has at most 34 characters; OFX's bank, branch and account ids together at most 55. */
export const MAX_ACCOUNT_OTHER_ID_LENGTH = 55;

export type NormalizedStatement = {
	format: StatementFormat;
	layout: string | null;
	accountIban: string | null;
	/** CAMT.053: `Acct/Id/Othr/Id`; MT940: `:25:` without an IBAN. */
	accountOtherId: string | null;
	bank: string | null;
	/** CAMT.053: `Acct/Svcr/FinInstnId/BIC` or `BICFI`; MT940: the header's BIC. */
	servicerBic: string | null;
	accountCurrency: string;
	sequenceNumber: string | null;
	entriesSkipped: number;
	/** CAMT.053: `OPBD`/`PRCD`; MT940: `:60F:`/`:60M:`. */
	openingBalance: StatementBalance | null;
	/** CAMT.053: `CLBD`; MT940: `:62F:`/`:62M:`; OFX: `LEDGERBAL` dated on or after every entry. */
	closingBalance: StatementBalance | null;
	/** OFX: `DTEND`, or an earlier `DTASOF`. Only OFX dates its balance apart from its period. */
	periodThrough?: string | null;
	rows: NormalizedRow[];
};

export type ParseResult = {
	files: number;
	formats: StatementFormat[];
	layouts: string[];
	statements: NormalizedStatement[];
};

export type ParseRunnerOutput = ({ok: true} & ParseResult) | {ok: false; code: ParseRefusalCode; layout?: string};
