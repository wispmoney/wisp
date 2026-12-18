import {BadRequestException} from '@nestjs/common';
import type {BankImportLayoutField, CorrectBankImportLayoutProposalRequest} from '@wisp/contracts';
import {BANK_IMPORT_LAYOUT_FIELDS} from '@wisp/contracts';
import {z} from 'zod';

import {
	CSV_DATE_FORMATS,
	CsvAmount,
	CsvByDirection,
	CsvLayout,
	MAX_LAYOUT_COLUMNS,
	csvLayoutColumnCount,
} from './parsers/csv-layout';

export const INVALID_LAYOUT_CORRECTION = 'mapping must list the columns and how amounts and dates are written.';
export const OTHER_LAYOUT_FILE = 'Choose the file these columns were worked out for.';
export const COLUMN_NOT_IN_FILE = (column: number) => `This file has no column ${column}.`;
export const COLUMN_USED_TWICE = (column: number) =>
	`Column ${column} is chosen twice. Choose one thing for each column.`;
export const DATE_COLUMN_MISSING = 'Choose the column with the date.';
export const DIRECTION_WORDS_MISSING = 'Enter the words that mean money out and money in.';
export const BALANCE_SIDE_MISSING = 'Choose whether the balance is the one after or before each row.';
export const LAYOUT_UNREADABLE =
	"Some dates or amounts don't read with these columns. Check the date and amount columns and how dates are written.";
const AMOUNT_COLUMNS_MISSING: Record<CsvAmount['kind'], string> = {
	signed: 'Choose the column with the amount.',
	positiveOut: 'Choose the column with the amount.',
	direction: 'Choose the amount column and the column that says whether money went out or came in.',
	debitCredit: 'Choose the money out and money in columns.',
};
const AMOUNT_FIELDS: Record<CsvAmount['kind'], readonly BankImportLayoutField[]> = {
	signed: ['amount'],
	positiveOut: ['amount'],
	direction: ['amount', 'direction'],
	debitCredit: ['moneyOut', 'moneyIn'],
};
const DATE_FIELDS: ReadonlySet<BankImportLayoutField> = new Set(['date', 'transactionDate', 'valueDate']);
const BY_DIRECTION_FIELDS: ReadonlySet<BankImportLayoutField> = new Set(['counterparty', 'counterpartyAccount']);

const correctionSchema = z.object({
	columns: z
		.array(
			z.object({
				field: z.enum(BANK_IMPORT_LAYOUT_FIELDS),
				column: z.number().int().min(1).max(MAX_LAYOUT_COLUMNS),
				onlyFor: z.enum(['moneyIn', 'moneyOut']).optional(),
			}),
		)
		.max(MAX_LAYOUT_COLUMNS * 2),
	amount: z.enum(['signed', 'positiveOut', 'direction', 'debitCredit']),
	direction: z.object({moneyOut: z.string(), moneyIn: z.string()}).nullable(),
	balance: z.enum(['after', 'before']).nullable(),
	accountLine: z.number().int().min(1).nullable(),
	dateFormat: z.enum(CSV_DATE_FORMATS),
});

/** The multipart `mapping` field, JSON text; anything else answers no correction. */
export function parseLayoutCorrection(value: unknown): CorrectBankImportLayoutProposalRequest {
	let parsed: unknown;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : null;
	} catch {
		parsed = null;
	}
	const correction = correctionSchema.safeParse(parsed);
	if (!correction.success) throw new BadRequestException(INVALID_LAYOUT_CORRECTION);
	return correction.data;
}

/**
 * The proposal's layout with the owner's columns, amount kind, balance side, account line and date format. What the
 * owner cannot correct is kept: how the file is recognised and split, the decimal mark and separators, and a currency
 * the file states. Without a currency column the owner picks the currency, as for a file that states none.
 */
export function correctLayout(
	proposed: CsvLayout,
	currencyNeeded: boolean,
	correction: CorrectBankImportLayoutProposalRequest,
	defaultCurrency: string,
): {layout: unknown; currencyNeeded: boolean} {
	const columnCount = csvLayoutColumnCount(proposed);
	const byColumn = new Map<number, BankImportLayoutField[]>();
	const byField = new Map<BankImportLayoutField, CorrectBankImportLayoutProposalRequest['columns']>();
	for (const entry of correction.columns) {
		if (entry.column > columnCount) throw new BadRequestException(COLUMN_NOT_IN_FILE(entry.column));
		if (entry.onlyFor && !BY_DIRECTION_FIELDS.has(entry.field)) {
			throw new BadRequestException(INVALID_LAYOUT_CORRECTION);
		}
		byColumn.set(entry.column, [...(byColumn.get(entry.column) ?? []), entry.field]);
		byField.set(entry.field, [...(byField.get(entry.field) ?? []), entry]);
	}
	// A date column that says a word such as `offen` on rows not booked yet also marks them pending.
	for (const [column, fields] of byColumn) {
		const pendingOnDate =
			fields.length === 2 && fields.includes('pending') && fields.some((field) => DATE_FIELDS.has(field));
		if (fields.length > 1 && !pendingOnDate) throw new BadRequestException(COLUMN_USED_TWICE(column));
	}
	const one = (field: BankImportLayoutField): number | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length > 1) throw new BadRequestException(INVALID_LAYOUT_CORRECTION);
		return entries[0] === undefined ? undefined : entries[0].column - 1;
	};
	const byDirection = (field: BankImportLayoutField): number | CsvByDirection | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length === 1 && !entries[0].onlyFor) return entries[0].column - 1;
		const moneyIn = entries.find(({onlyFor}) => onlyFor === 'moneyIn');
		const moneyOut = entries.find(({onlyFor}) => onlyFor === 'moneyOut');
		if (entries.length === 2 && moneyIn && moneyOut)
			return {moneyIn: moneyIn.column - 1, moneyOut: moneyOut.column - 1};
		if (entries.length > 0) throw new BadRequestException(INVALID_LAYOUT_CORRECTION);
		return undefined;
	};

	const bookingDate = one('date');
	if (bookingDate === undefined) throw new BadRequestException(DATE_COLUMN_MISSING);
	const kind = correction.amount;
	const amountFields = (['amount', 'direction', 'moneyOut', 'moneyIn'] as const).filter((field) =>
		byField.has(field),
	);
	if (
		amountFields.length !== AMOUNT_FIELDS[kind].length ||
		!AMOUNT_FIELDS[kind].every((field) => amountFields.includes(field as (typeof amountFields)[number]))
	) {
		throw new BadRequestException(AMOUNT_COLUMNS_MISSING[kind]);
	}
	let amount: CsvAmount;
	if (kind === 'debitCredit') {
		amount = {kind, debitColumn: one('moneyOut')!, creditColumn: one('moneyIn')!};
	} else if (kind === 'direction') {
		const moneyOut = correction.direction?.moneyOut.trim();
		const moneyIn = correction.direction?.moneyIn.trim();
		if (!moneyOut || !moneyIn || moneyOut === moneyIn) throw new BadRequestException(DIRECTION_WORDS_MISSING);
		amount = {kind, column: one('amount')!, directionColumn: one('direction')!, debit: moneyOut, credit: moneyIn};
	} else {
		amount = {kind, column: one('amount')!};
	}
	const balanceColumn = one('balance');
	if (balanceColumn !== undefined && correction.balance === null) throw new BadRequestException(BALANCE_SIDE_MISSING);
	const account = one('account');
	if (account !== undefined && correction.accountLine !== null)
		throw new BadRequestException(INVALID_LAYOUT_CORRECTION);
	const currencyColumn = one('currency');
	const description = (byField.get('description') ?? []).map(({column}) => column - 1);

	const {
		bookingDate: _bookingDate,
		transactionDate: _transactionDate,
		valueDate: _valueDate,
		amount: _amount,
		balance: _balance,
		currency: proposedCurrency,
		accountIban: _accountIban,
		accountIbanLine: _accountIbanLine,
		oneAccountColumn,
		counterpartyName: _counterpartyName,
		counterpartyIban: _counterpartyIban,
		pendingColumn: _pendingColumn,
		description: _description,
		continuationColumn,
		dateFormat: _dateFormat,
		...kept
	} = proposed;
	const optional = <K extends string>(key: K, value: number | CsvByDirection | undefined) =>
		value === undefined ? {} : {[key]: value};
	let currency: CsvLayout['currency'] = proposedCurrency;
	if (currencyColumn !== undefined) currency = {column: currencyColumn};
	else if ('column' in proposedCurrency) currency = {fixed: defaultCurrency};
	return {
		currencyNeeded: currencyColumn === undefined && ('column' in proposedCurrency || currencyNeeded),
		layout: {
			...kept,
			dateFormat: correction.dateFormat,
			currency,
			bookingDate,
			...optional('transactionDate', one('transactionDate')),
			...optional('valueDate', one('valueDate')),
			amount,
			...(balanceColumn === undefined ? {} : {balance: {column: balanceColumn, when: correction.balance}}),
			...optional('accountIban', account),
			...(correction.accountLine === null ? {} : {accountIbanLine: correction.accountLine - 1}),
			// A column naming the account without an IBAN still keeps a later file to one account.
			...(account === undefined && correction.accountLine === null
				? optional('oneAccountColumn', oneAccountColumn)
				: {}),
			...optional('counterpartyName', byDirection('counterparty')),
			...optional('counterpartyIban', byDirection('counterpartyAccount')),
			...optional('pendingColumn', one('pending')),
			description,
			...(continuationColumn !== undefined && description.includes(continuationColumn)
				? {continuationColumn}
				: {}),
		},
	};
}
