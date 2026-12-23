import type {
	BankImportLayoutErrorCode,
	BankImportLayoutField,
	CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {correctBankImportLayoutProposalRequestSchema} from '@wisp/contracts';

import {invalidRequest} from '@core/errors/wisp.error';
import {invalidSchemaRequest} from '@core/validation/zod-validation.pipe';

import {
	CSV_DATE_FORMATS,
	CsvAmount,
	CsvByDirection,
	CsvLayout,
	csvLayoutColumnCount,
} from '../parsers/tables/csv-layout';
import {BankImportLayoutRefusalError} from './bank-import-layout-refusal.error';

const refuse = (code: BankImportLayoutErrorCode, details: {column?: number} = {}) =>
	new BankImportLayoutRefusalError(400, code, details);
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
const ANY_AMOUNT_FIELD: ReadonlySet<BankImportLayoutField> = new Set(Object.values(AMOUNT_FIELDS).flat());
const DATE_FIELDS: ReadonlySet<BankImportLayoutField> = new Set([
	'date',
	'transactionDate',
	'valueDate',
	'settlementDate',
]);
const BY_DIRECTION_FIELDS: ReadonlySet<BankImportLayoutField> = new Set(['counterparty', 'counterpartyAccount']);

export const BANK_IMPORT_MAPPING_FIELD = 'mapping';
const refuseMapping = (path: string, rule: string) =>
	invalidRequest([{field: `${BANK_IMPORT_MAPPING_FIELD}.${path}`, rule}]);

export function parseLayoutCorrection(value: unknown): CorrectBankImportLayoutProposalRequest {
	let parsed: unknown;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : undefined;
	} catch {
		throw invalidRequest([{field: BANK_IMPORT_MAPPING_FIELD, rule: 'Must be JSON.'}]);
	}
	const correction = correctBankImportLayoutProposalRequestSchema.safeParse(parsed);
	if (!correction.success) throw invalidSchemaRequest(correction.error, [BANK_IMPORT_MAPPING_FIELD]);
	if (!CSV_DATE_FORMATS.some((format) => format === correction.data.dateFormat))
		throw refuseMapping('dateFormat', `Must be one of ${CSV_DATE_FORMATS.join(', ')}.`);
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
	type Entry = CorrectBankImportLayoutProposalRequest['columns'][number] & {index: number};
	const byField = new Map<BankImportLayoutField, Entry[]>();
	for (const [index, entry] of correction.columns.entries()) {
		if (entry.column > columnCount) throw refuse('column_not_in_file', {column: entry.column});
		if (entry.onlyFor && !BY_DIRECTION_FIELDS.has(entry.field)) {
			throw refuseMapping(
				`columns.${index}.onlyFor`,
				`Only ${[...BY_DIRECTION_FIELDS].join(' and ')} can use onlyFor.`,
			);
		}
		byColumn.set(entry.column, [...(byColumn.get(entry.column) ?? []), entry.field]);
		byField.set(entry.field, [...(byField.get(entry.field) ?? []), {...entry, index}]);
	}
	for (const [column, fields] of byColumn) {
		const pendingOnDate =
			fields.length === 2 && fields.includes('pending') && fields.some((field) => DATE_FIELDS.has(field));
		if (fields.length > 1 && !pendingOnDate) throw refuse('column_used_twice', {column});
	}
	const one = (field: BankImportLayoutField): number | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length > 1)
			throw refuseMapping(`columns.${entries[1].index}.field`, `Only one column can hold ${field}.`);
		return entries[0] === undefined ? undefined : entries[0].column - 1;
	};
	const byDirection = (field: BankImportLayoutField): number | CsvByDirection | undefined => {
		const entries = byField.get(field) ?? [];
		if (entries.length === 1 && !entries[0].onlyFor) return entries[0].column - 1;
		const moneyIn = entries.find(({onlyFor}) => onlyFor === 'moneyIn');
		const moneyOut = entries.find(({onlyFor}) => onlyFor === 'moneyOut');
		if (entries.length === 2 && moneyIn && moneyOut)
			return {moneyIn: moneyIn.column - 1, moneyOut: moneyOut.column - 1};
		const last = entries.at(-1);
		if (last)
			throw refuseMapping(
				`columns.${last.index}.onlyFor`,
				`${field} takes one column without onlyFor, or two: one for moneyIn and one for moneyOut.`,
			);
		return undefined;
	};

	const bookingDate = one('date');
	if (bookingDate === undefined) throw refuse('date_column_missing');
	const kind = correction.amount;
	if (!AMOUNT_FIELDS[kind].every((field) => byField.has(field))) throw refuse(AMOUNT_COLUMNS_MISSING[kind]);
	const extra = correction.columns.findIndex(
		({field}) => ANY_AMOUNT_FIELD.has(field) && !AMOUNT_FIELDS[kind].includes(field),
	);
	if (extra >= 0)
		throw refuseMapping(
			`columns.${extra}.field`,
			`The ${kind} amount reads only ${AMOUNT_FIELDS[kind].join(' and ')}.`,
		);
	let amount: CsvAmount;
	if (kind === 'debitCredit') {
		amount = {kind, debitColumn: one('moneyOut')!, creditColumn: one('moneyIn')!};
	} else if (kind === 'direction') {
		const moneyOut = correction.direction?.moneyOut.trim();
		const moneyIn = correction.direction?.moneyIn.trim();
		if (!moneyOut || !moneyIn) throw refuse('direction_words_missing');
		if (moneyOut === moneyIn) throw refuseMapping('direction.moneyIn', 'Must differ from moneyOut.');
		amount = {kind, column: one('amount')!, directionColumn: one('direction')!, debit: moneyOut, credit: moneyIn};
	} else {
		amount = {kind, column: one('amount')!};
	}
	const balanceColumn = one('balance');
	if (balanceColumn !== undefined && correction.balance === null) throw refuse('balance_side_missing');
	const account = one('account');
	if (account !== undefined && correction.accountLine !== null)
		throw refuseMapping('accountLine', 'Must be null when a column holds the account.');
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
