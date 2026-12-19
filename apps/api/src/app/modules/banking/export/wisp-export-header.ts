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

// CSV: a spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` (or a tab before one) as a formula, and
// hides a leading apostrophe.
const FORMULA_GUARDED = /^[=+\-@\t']/;

export function guardFormula(text: string): string {
	return FORMULA_GUARDED.test(text) ? `'${text}` : text;
}

export function unguardFormula(text: string): string {
	return text.startsWith("'") && FORMULA_GUARDED.test(text.slice(1)) ? text.slice(1) : text;
}
