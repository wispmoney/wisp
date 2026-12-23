import {z} from 'zod';

const column = z.int().min(0);
const byDirection = z.strictObject({moneyIn: column, moneyOut: column});
const withDirection = z.strictObject({
	column,
	direction: column,
	moneyIn: z.string().min(1),
	moneyOut: z.string().min(1),
});
const cell = z.strictObject({line: z.int().min(0), column});

const tableColumns = z.strictObject({
	delimiter: z.string().length(1).default(','),
	quote: z.string().length(1).default('"'),
	firstRow: z.int().min(0),
	lastRow: z.int().min(0).optional(),
	notBooked: z.strictObject({column, text: z.string().min(1)}).optional(),
	dateFormat: z.string(),
	bookingDate: column,
	valueDate: column.optional(),
	transactionDate: column.optional(),
	amount: z.union([column, byDirection, withDirection]),
	amountCopies: z.array(column).default([]),
	decimal: z.enum(['.', ',']),
	currency: z.string().length(3),
	balance: z.union([column, z.strictObject({before: column})]).optional(),
	openingBalance: cell.optional(),
	closingBalance: cell.optional(),
	accountLine: z.int().min(0).optional(),
	accountColumn: column.optional(),
	counterpartyName: byDirection.optional(),
	counterpartyIban: z.union([column, byDirection]).optional(),
	description: z.array(column),
});

const replacement = z.strictObject({
	column: column.optional(),
	match: z.string().min(1),
	with: z.array(z.string().min(1)).min(1),
	each: z.enum(['text', 'row']),
});

export const rewriteRules = z.strictObject({
	language: z.enum(['de', 'en', 'fr', 'it', 'nl', 'pl', 'sv']),
	keep: z.array(z.string().min(1)),
	textDates: z.array(z.string().regex(/^(?:[DMY]+[^A-Z][^A-Z]?[DMY]|(?:DD)?MM(?:YYYY|YY)?$)/)).default([]),
	textTimes: z.array(z.enum(['HHMMSS', 'HH.MM.SS', 'HH.MM'])).default([]),
	sameAmounts: z.boolean().default(false),
	replace: z.array(replacement).default([]),
	rowOrder: z.enum(['oldest-first', 'newest-first']).optional(),
	columns: tableColumns.optional(),
});

export type RewriteRules = z.output<typeof rewriteRules>;
export type TableColumns = z.output<typeof tableColumns>;
