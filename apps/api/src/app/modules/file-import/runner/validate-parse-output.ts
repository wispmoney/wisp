import {normalizeIban} from '@modules/banking/bank-text/iban';

import {MAX_ARCHIVE_ENTRIES, MAX_LAYOUT_COLUMNS, MAX_ROWS_PER_DROP} from '../parsers/parse-limits';
import {
	INSTITUTION_BIC,
	MAX_ACCOUNT_OTHER_ID_LENGTH,
	NormalizedRow,
	NormalizedStatement,
	PARSE_REFUSAL_CODES,
	ParseRefusal,
	ParseRefusalCode,
	ParseResult,
	STATEMENT_BANKS,
	STATEMENT_FORMATS,
	StatementBalance,
	StatementFormat,
} from '../parsers/parse-result';
import {CSV_DELIMITERS, CSV_TEXT_ENCODINGS, CsvLayout, isCsvLayoutId} from '../parsers/tables/csv-layout';
import {CSV_LAYOUTS, namesNoAccount} from '../parsers/tables/csv-layouts';
import {
	MAX_COLUMN_SHAPES,
	MAX_HEADER_CELL_LENGTH,
	MAX_MASKED_CELL_LENGTH,
	isPlainWord,
} from '../parsers/tables/table-mask';
import {MAX_EXAMPLE_LENGTH, TableExample, TableSample, TableShape} from '../parsers/tables/table-sample';
import {CURRENCY_CODE, ISO_CURRENCY_CODES} from '../parsers/values/currency-codes';
import {DATE_PATTERNS, isCalendarDate} from '../parsers/values/dates';
import {PreviewChildOutput, SampleChildOutput} from './parse-runner.protocol';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^-?\d{1,15}(\.\d{1,8})?$/;
const TEXT_LIMITS = {
	bankReference: 255,
	counterpartyName: 255,
	remittanceInformation: 10_000,
	description: 500,
	bankTransactionCode: 64,
	bankTransactionSubCode: 64,
	referenceNumber: 255,
} as const;
const MAX_SEQUENCE_NUMBER_LENGTH = 32;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;
const MASKED = /^[^\p{L}\p{N}]*(?:[aA9][^\p{L}\p{N}]*)*$/u;
const MAX_WRITTEN_DATE_LENGTH = 64;

const NO_ACCOUNT_CSV_LAYOUTS = CSV_LAYOUTS.filter(namesNoAccount);

type ValidatedParseOutput = {ok: true; result: ParseResult} | {ok: false; code: ParseRefusalCode; layout?: string};

export function validateParseOutput(output: unknown, owned: readonly CsvLayout[] = []): ValidatedParseOutput {
	const record = asRecord(output);
	if (record.ok === false) {
		if (record.code !== 'layout_not_recognized') return refusalOf(record);
		if (!isCsvLayoutId(record.layout)) throw new ParseRefusal('parse_failed');
		return {ok: false, code: 'layout_not_recognized', layout: record.layout};
	}
	if (record.ok !== true) throw new ParseRefusal('parse_failed');
	const files = record.files;
	if (typeof files !== 'number' || !Number.isInteger(files) || files < 1 || files > MAX_ARCHIVE_ENTRIES) {
		throw new ParseRefusal('parse_failed');
	}
	const formats = record.formats;
	if (
		!Array.isArray(formats) ||
		formats.length === 0 ||
		formats.length > files ||
		new Set(formats).size !== formats.length
	) {
		throw new ParseRefusal('parse_failed');
	}
	if (!Array.isArray(record.statements)) throw new ParseRefusal('parse_failed');

	const fileFormats = formats.map(validFormat);
	const layouts = record.layouts;
	if (
		!Array.isArray(layouts) ||
		layouts.length > files ||
		new Set(layouts).size !== layouts.length ||
		!layouts.every(isCsvLayoutId) ||
		layouts.length > 0 !== fileFormats.includes('csv')
	) {
		throw new ParseRefusal('parse_failed');
	}
	let rowCount = 0;
	const statements = record.statements.map((value) => {
		const rows = asRecord(value).rows;
		if (!Array.isArray(rows)) throw new ParseRefusal('parse_failed');
		rowCount += rows.length;
		if (rowCount > MAX_ROWS_PER_DROP) throw new ParseRefusal('too_many_rows');
		const statement = validateStatement(value, owned);
		if (!fileFormats.includes(statement.format)) throw new ParseRefusal('parse_failed');
		if (statement.layout !== null && !layouts.includes(statement.layout)) throw new ParseRefusal('parse_failed');
		return statement;
	});
	return {ok: true, result: {files, formats: fileFormats, layouts, statements}};
}

function validateStatement(value: unknown, owned: readonly CsvLayout[]): NormalizedStatement {
	const statement = asRecord(value);
	const accountIban = statement.accountIban === null ? null : normalizeIban(asString(statement.accountIban));
	if (statement.accountIban !== null && !accountIban) throw new ParseRefusal('parse_failed');
	const accountOtherId = accountIban ? null : cleanText(statement.accountOtherId, MAX_ACCOUNT_OTHER_ID_LENGTH, true);
	const bank = statement.bank;
	const format = validFormat(statement.format);
	const layout = statement.layout;
	if (format === 'csv' ? !isCsvLayoutId(layout) : layout !== null) throw new ParseRefusal('parse_failed');
	const banks: readonly unknown[] =
		format === 'csv'
			? [...NO_ACCOUNT_CSV_LAYOUTS, ...owned].filter(({id}) => id === layout).map(({bank}) => bank)
			: STATEMENT_BANKS;
	if (bank !== null && (!banks.includes(bank) || accountIban || accountOtherId)) {
		throw new ParseRefusal('parse_failed');
	}
	if (!accountIban && !accountOtherId && !bank) throw new ParseRefusal('parse_failed');
	const entriesSkipped = statement.entriesSkipped;
	if (typeof entriesSkipped !== 'number' || !Number.isInteger(entriesSkipped) || entriesSkipped < 0) {
		throw new ParseRefusal('parse_failed');
	}
	return {
		format,
		layout: layout as string | null,
		accountIban,
		accountOtherId,
		bank: bank as string | null,
		servicerBic: validBic(statement.servicerBic),
		accountCurrency: validCurrency(statement.accountCurrency),
		sequenceNumber: cleanText(statement.sequenceNumber, MAX_SEQUENCE_NUMBER_LENGTH, true),
		entriesSkipped,
		openingBalance: validBalance(statement.openingBalance),
		closingBalance: validBalance(statement.closingBalance),
		...(statement.periodThrough !== undefined && {periodThrough: validDate(statement.periodThrough)}),
		rows: (statement.rows as unknown[]).map(validateRow),
	};
}

function validateRow(value: unknown): NormalizedRow {
	const row = asRecord(value);
	const amount = validAmount(row.amount);
	const creditDebitIndicator = row.creditDebitIndicator;
	if (creditDebitIndicator !== 'CRDT' && creditDebitIndicator !== 'DBIT') throw new ParseRefusal('parse_failed');
	const negative = amount.startsWith('-');
	const nonZero = /[1-9]/.test(amount);
	if (creditDebitIndicator === 'CRDT' ? negative : nonZero && !negative) throw new ParseRefusal('parse_failed');
	const counterpartyIban = row.counterpartyIban === null ? null : normalizeIban(asString(row.counterpartyIban));
	return {
		bookingDate: validDate(row.bookingDate),
		valueDate: validDate(row.valueDate),
		transactionDate: validDate(row.transactionDate),
		amount,
		creditDebitIndicator,
		currency: validCurrency(row.currency),
		balanceAfter: row.balanceAfter === null ? null : validAmount(row.balanceAfter),
		bankReference: cleanText(row.bankReference, TEXT_LIMITS.bankReference),
		counterpartyName: singleSpacedText(row.counterpartyName, TEXT_LIMITS.counterpartyName),
		counterpartyIban,
		remittanceInformation: singleSpacedText(row.remittanceInformation, TEXT_LIMITS.remittanceInformation),
		description: singleSpacedText(row.description, TEXT_LIMITS.description),
		bankTransactionCode: cleanText(row.bankTransactionCode, TEXT_LIMITS.bankTransactionCode),
		bankTransactionSubCode: cleanText(row.bankTransactionSubCode, TEXT_LIMITS.bankTransactionSubCode),
		referenceNumber: cleanText(row.referenceNumber, TEXT_LIMITS.referenceNumber),
	};
}

function validBalance(value: unknown): StatementBalance | null {
	if (value === null) return null;
	const balance = asRecord(value);
	const date = validDate(balance.date);
	if (date === null) throw new ParseRefusal('parse_failed');
	return {date, amount: validAmount(balance.amount)};
}

function validBic(value: unknown): string | null {
	if (value === null) return null;
	if (typeof value !== 'string' || !INSTITUTION_BIC.test(value)) throw new ParseRefusal('parse_failed');
	return value;
}

function validFormat(value: unknown): StatementFormat {
	if (!(STATEMENT_FORMATS as readonly unknown[]).includes(value)) throw new ParseRefusal('parse_failed');
	return value as StatementFormat;
}

function validDate(value: unknown): string | null {
	if (value === null) return null;
	const date = asString(value);
	if (!DATE.test(date) || new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date) {
		throw new ParseRefusal('parse_failed');
	}
	return date;
}

function validAmount(value: unknown): string {
	const amount = asString(value);
	if (!AMOUNT.test(amount)) throw new ParseRefusal('parse_failed');
	return amount;
}

function validCurrency(value: unknown): string {
	const currency = asString(value);
	if (!CURRENCY_CODE.test(currency)) throw new ParseRefusal('parse_failed');
	return currency;
}

function cleanText(value: unknown, maxLength: number, exact = false): string | null {
	if (value === null) return null;
	const text = asString(value).replace(CONTROL_CHARACTERS, ' ').trim();
	if (!text) return null;
	if (text.length <= maxLength) return text;
	if (exact) throw new ParseRefusal('parse_failed');
	return text.slice(0, maxLength);
}

function singleSpacedText(value: unknown, maxLength: number): string | null {
	return value === null
		? null
		: cleanText(asString(value).replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' '), maxLength);
}

function asRecord(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ParseRefusal('parse_failed');
	return value as Record<string, unknown>;
}

function asString(value: unknown): string {
	if (typeof value !== 'string') throw new ParseRefusal('parse_failed');
	return value;
}

export function validateSampleOutput(output: unknown): SampleChildOutput {
	const record = asRecord(output);
	if (record.ok === false) return refusalOf(record);
	if (record.ok !== true) throw new ParseRefusal('parse_failed');
	const sample = asRecord(record.sample);
	const columnCount = whole(sample.columnCount, 2, MAX_LAYOUT_COLUMNS);
	const header = sample.header === null ? null : textCells(sample.header, columnCount, Number.POSITIVE_INFINITY);
	const masked = asRecord(sample.masked);
	const maskedHeader =
		masked.header === null ? null : textCells(masked.header, columnCount, 2 * MAX_HEADER_CELL_LENGTH);
	if ((header === null) !== (maskedHeader === null)) throw new ParseRefusal('parse_failed');
	const plain = (cell: string) => MASKED.test(cell) || ISO_CURRENCY_CODES.has(cell);
	const rowCell = (cell: string) => plain(cell) || isPlainWord(cell);
	const maskedCells = (value: unknown, allowed: (cell: string) => boolean) => {
		// JavaScript: a string counts a character outside the basic plane as two units.
		const cells = textCells(value, MAX_LAYOUT_COLUMNS, 2 * MAX_MASKED_CELL_LENGTH);
		if (!cells.every(allowed)) throw new ParseRefusal('parse_failed');
		return cells;
	};
	if (typeof sample.textSpills !== 'boolean') throw new ParseRefusal('parse_failed');
	if (sample.endsWithLineBreak !== null && typeof sample.endsWithLineBreak !== 'boolean') {
		throw new ParseRefusal('parse_failed');
	}
	if (typeof sample.endsInCutRow !== 'boolean') throw new ParseRefusal('parse_failed');
	const list = (value: unknown, max: number) => {
		if (!Array.isArray(value) || value.length > max) throw new ParseRefusal('parse_failed');
		return value as unknown[];
	};
	const validated: TableSample = {
		shape: tableShape(sample.shape),
		columnCount,
		skipBefore: whole(sample.skipBefore, 0, Number.MAX_SAFE_INTEGER),
		rowsAbove: whole(sample.rowsAbove, 0, Number.MAX_SAFE_INTEGER),
		skipAfter: whole(sample.skipAfter, 0, Number.MAX_SAFE_INTEGER),
		rowsBelow: whole(sample.rowsBelow, 0, Number.MAX_SAFE_INTEGER),
		endsWithLineBreak: sample.endsWithLineBreak,
		endsInCutRow: sample.endsInCutRow,
		header,
		continuationColumn:
			sample.continuationColumn === null ? null : whole(sample.continuationColumn, 0, columnCount - 1),
		textSpills: sample.textSpills,
		rowCount: whole(sample.rowCount, 1, Number.MAX_SAFE_INTEGER),
		examples: list(sample.examples, columnCount).map(validateExample),
		masked: {
			header: maskedHeader,
			linesAbove: list(masked.linesAbove, 10).map((value) => {
				const line = asRecord(value);
				return {line: whole(line.line, 0, Number.MAX_SAFE_INTEGER), cells: maskedCells(line.cells, plain)};
			}),
			rows: list(masked.rows, 3).map((row) => maskedCells(row, rowCell)),
			linesBelow: list(masked.linesBelow, 3).map((row) => maskedCells(row, plain)),
			columnShapes: maskedCells(masked.columnShapes, (cell) => MASKED.test(cell)),
			columns: list(masked.columns, MAX_LAYOUT_COLUMNS).map((value) => {
				const hint = asRecord(value);
				const shapes = maskedCells(list(hint.shapes, MAX_COLUMN_SHAPES), (cell) => MASKED.test(cell));
				if (typeof hint.sameValue !== 'boolean') throw new ParseRefusal('parse_failed');
				return {shapes, sameValue: hint.sameValue};
			}),
		},
	};
	if (validated.examples.length !== columnCount) throw new ParseRefusal('parse_failed');
	if (validated.masked.columns.length !== columnCount) throw new ParseRefusal('parse_failed');
	if (validated.masked.rows.some((row) => row.length > columnCount)) throw new ParseRefusal('parse_failed');
	if (validated.masked.columnShapes.length !== columnCount) throw new ParseRefusal('parse_failed');
	return {ok: true, sample: validated};
}

function validateExample(value: unknown): TableExample | null {
	if (value === null) return null;
	const example = asRecord(value);
	const text = singleSpacedText(example.text, 2 * MAX_EXAMPLE_LENGTH);
	const readAs = Object.entries(asRecord(example.readAs));
	if (text === null || typeof example.isDayCount !== 'boolean') throw new ParseRefusal('parse_failed');
	if (
		readAs.some(([format, date]) => !(format in DATE_PATTERNS) || typeof date !== 'string' || !isCalendarDate(date))
	)
		throw new ParseRefusal('parse_failed');
	return {text, readAs: Object.fromEntries(readAs), isDayCount: example.isDayCount};
}

export function validatePreviewOutput(output: unknown, layout: CsvLayout): PreviewChildOutput {
	const record = asRecord(output);
	if (record.ok === false) return refusalOf(record);
	if (record.ok !== true || !Array.isArray(record.statements)) throw new ParseRefusal('parse_failed');
	let rowCount = 0;
	const statements = record.statements.map((value) => {
		const statement = validateStatement(value, [layout]);
		rowCount += statement.rows.length;
		if (rowCount > MAX_ROWS_PER_DROP) throw new ParseRefusal('too_many_rows');
		if (statement.format !== 'csv' || statement.layout !== layout.id) throw new ParseRefusal('parse_failed');
		return statement;
	});
	const dateExample = dateReading(record.dateExample);
	const dateCheck = record.dateCheck === null ? null : dateReading(record.dateCheck);
	if (typeof record.endsInAmount !== 'boolean') throw new ParseRefusal('parse_failed');
	return {ok: true, statements, dateExample, dateCheck, endsInAmount: record.endsInAmount};
}

function dateReading(value: unknown): {written: string; date: string} {
	const reading = asRecord(value);
	const written = cleanText(reading.written, MAX_WRITTEN_DATE_LENGTH);
	const date = validDate(reading.date);
	if (!written || !date) throw new ParseRefusal('parse_failed');
	return {written, date};
}

function refusalOf(record: Record<string, unknown>): {ok: false; code: ParseRefusalCode} {
	const code = record.code;
	if (typeof code !== 'string' || !(PARSE_REFUSAL_CODES as readonly string[]).includes(code) || 'layout' in record) {
		throw new ParseRefusal('parse_failed');
	}
	return {ok: false, code: code as ParseRefusalCode};
}

function tableShape(value: unknown): TableShape {
	const shape = asRecord(value);
	if (shape.source === 'xlsx' && Object.keys(shape).length === 1) return {source: 'xlsx'};
	if (
		shape.source !== 'text' ||
		Object.keys(shape).length !== 4 ||
		!(CSV_DELIMITERS as readonly unknown[]).includes(shape.delimiter) ||
		(shape.quote !== '"' && shape.quote !== "'") ||
		!(CSV_TEXT_ENCODINGS as readonly unknown[]).includes(shape.encoding)
	) {
		throw new ParseRefusal('parse_failed');
	}
	return shape as TableShape;
}

function whole(value: unknown, min: number, max: number): number {
	if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
		throw new ParseRefusal('parse_failed');
	}
	return value as number;
}

function textCells(value: unknown, maxCells: number, maxLength: number): string[] {
	if (
		!Array.isArray(value) ||
		value.length > maxCells ||
		!value.every((cell) => typeof cell === 'string' && cell.length <= maxLength)
	) {
		throw new ParseRefusal('parse_failed');
	}
	return value as string[];
}
