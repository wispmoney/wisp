/** The columns of the transactions CSV Wisp exports, in order. Category, Note and Tags are for reading, not imported. */
export const WISP_EXPORT_HEADER = [
	'Booking date',
	'Value date',
	'Transaction date',
	'Account',
	'Account IBAN',
	'Currency',
	'Amount',
	'Status',
	'Counterparty',
	'Counterparty IBAN',
	'Description',
	'Category',
	'Note',
	'Tags',
] as const;

/**
 * A spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` (or a tab before one) as a formula, and bank text
 * comes from anyone who can send a payment, so the export starts such a text cell with an apostrophe. A cell that
 * starts with an apostrophe gets one too, which a spreadsheet hides, so reading the file back can take exactly one off.
 */
const FORMULA_GUARDED = /^[=+\-@\t']/;

export function guardFormula(text: string): string {
	return FORMULA_GUARDED.test(text) ? `'${text}` : text;
}

/** The text of a cell `guardFormula` wrote. */
export function unguardFormula(text: string): string {
	return text.startsWith("'") && FORMULA_GUARDED.test(text.slice(1)) ? text.slice(1) : text;
}
