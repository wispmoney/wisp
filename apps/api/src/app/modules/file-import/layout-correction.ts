import type {
	BankImportLayoutErrorCode,
	BankImportLayoutField,
	CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {BANK_IMPORT_LAYOUT_FIELDS} from '@wisp/contracts';
import {z} from 'zod';

import {invalidRequest} from '@core/errors/wisp-error';

import {BankImportLayoutRefusalException} from './bank-import-layout-refusal.exception';
import {
	CSV_DATE_FORMATS,
	CsvAmount,
	CsvByDirection,
	CsvLayout,
	MAX_LAYOUT_COLUMNS,
	csvLayoutColumnCount,
} from './parsers/csv-layout';

const refuse = (code: BankImportLayoutErrorCode, details: {column?: number} = {}) =>
	new BankImportLayoutRefusalException(400, code, details);
const AMOUNT_COLUMNS_MISSING: Record<CsvAmount['kind'], BankImportLayoutErrorCode> = {
	signed: 'amount_column_missing',
	positiveOut: 'amount_column_missing',
	direction: 'direction_columns_missing',
	debitCredit: 'money_columns_missing',
};
const AMOUNT_FIELDS: Record<CsvAmount['kind'], readonly BankImportLayoutField[]> = {
	signed: ['amount'],
	positiveOut: ['amount'],
	direction: ['amount', 'direction'],
	debitCredit: ['moneyOut', 'moneyIn'],
};
const DATE_FIELDS: ReadonlySet<BankImportLayoutField> = new Set([
	'date',
	'transactionDate',
	'valueDate',
	'settlementDate',
]);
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

export function parseLayoutCorrection(value: unknown, field: string): CorrectBankImportLayoutProposalRequest {
	let parsed: unknown;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : undefined;
	} catch {
		throw invalidRequest([{field, rule: `${field} must be JSON.`}]);
	}
	const correction = correctionSchema.safeParse(parsed);
	if (!correction.success)
		throw invalidRequest(
			correction.error.issues.map(({path, message}) => ({
				field: [field, ...path.map(String)].join('.'),
				rule: message,
			})),
		);
	return correction.data;
}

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
		if (entry.column > columnCount) throw refuse('column_not_in_file', {column: entry.column});
		if (entry.onlyFor && !BY_DIRECTION_FIELDS.has(entry.field)) {
			throw refuse('correction_unreadable');
		}
		byColumn.set(entry.column, [...(byColumn.get(entry.column) ?? []), entry.field]);
		byField.set(entry.field, [...(byField.get(entry.field) ?? []), entry]);
	}
	for (const [column, fields] of byColumn) {
		const pendingOnDate =
			fields.length === 2 && fields.includes('pending') && fields.some((field) => DATE_FIELDS.has(field));
		if (fields.length > 1 && !pendingOnDate) throw refuse('column_used_twice', {column});
	}
	const one = (field: BankImportLayoutField): number | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length > 1) throw refuse('correction_unreadable');
		return entries[0] === undefined ? undefined : entries[0].column - 1;
	};
	const byDirection = (field: BankImportLayoutField): number | CsvByDirection | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length === 1 && !entries[0].onlyFor) return entries[0].column - 1;
		const moneyIn = entries.find(({onlyFor}) => onlyFor === 'moneyIn');
		const moneyOut = entries.find(({onlyFor}) => onlyFor === 'moneyOut');
		if (entries.length === 2 && moneyIn && moneyOut)
			return {moneyIn: moneyIn.column - 1, moneyOut: moneyOut.column - 1};
		if (entries.length > 0) throw refuse('correction_unreadable');
		return undefined;
	};

	const bookingDate = one('date');
	if (bookingDate === undefined) throw refuse('date_column_missing');
	const kind = correction.amount;
	const amountFields = (['amount', 'direction', 'moneyOut', 'moneyIn'] as const).filter((field) =>
		byField.has(field),
	);
	if (
		amountFields.length !== AMOUNT_FIELDS[kind].length ||
		!AMOUNT_FIELDS[kind].every((field) => amountFields.includes(field as (typeof amountFields)[number]))
	) {
		throw refuse(AMOUNT_COLUMNS_MISSING[kind]);
	}
	let amount: CsvAmount;
	if (kind === 'debitCredit') {
		amount = {kind, debitColumn: one('moneyOut')!, creditColumn: one('moneyIn')!};
	} else if (kind === 'direction') {
		const moneyOut = correction.direction?.moneyOut.trim();
		const moneyIn = correction.direction?.moneyIn.trim();
		if (!moneyOut || !moneyIn || moneyOut === moneyIn) throw refuse('direction_words_missing');
		amount = {kind, column: one('amount')!, directionColumn: one('direction')!, debit: moneyOut, credit: moneyIn};
	} else {
		amount = {kind, column: one('amount')!};
	}
	const balanceColumn = one('balance');
	if (balanceColumn !== undefined && correction.balance === null) throw refuse('balance_side_missing');
	const account = one('account');
	if (account !== undefined && correction.accountLine !== null) throw refuse('correction_unreadable');
	const currencyColumn = one('currency');
	const description = (byField.get('description') ?? []).map(({column}) => column - 1);

	const {
		bookingDate: _bookingDate,
		transactionDate: _transactionDate,
		valueDate: _valueDate,
		yearlessSettlementDate: _yearlessSettlementDate,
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
			...optional('yearlessSettlementDate', one('settlementDate')),
			amount,
			...(balanceColumn === undefined ? {} : {balance: {column: balanceColumn, when: correction.balance}}),
			...optional('accountIban', account),
			...(correction.accountLine === null ? {} : {accountIbanLine: correction.accountLine - 1}),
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
