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
