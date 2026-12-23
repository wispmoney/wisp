import {normalizeIban} from '../../../banking/bank-text/iban';
import {unguardFormula} from '../../../banking/export/wisp-export-header';
import {type CsvDialect, closesQuotes, endsWithLineBreak, readCsv} from '../containers/csv';
import {readWorkbook} from '../containers/workbook';
import {type WorkbookSheet} from '../containers/workbook-sheet';
import {MAX_ACCOUNT_OTHER_ID_LENGTH, NormalizedRow, NormalizedStatement, ParseRefusal} from '../parse-result';
import {CURRENCY_CODE} from '../values/currency-codes';
import {DIGITS_OF_DATE, type DateSystem, MONTH_NUMBERS, isCalendarDate, serialDate} from '../values/dates';
import {Decimal, amountScale, formatUnits, parseDecimal, parseWorkbookNumber} from '../values/decimal';
import {balancesAfter, runningBalanceHolds} from '../values/statement-balance';
import {
	BalanceLine,
	CsvByDirection,
	CsvDateFormat,
	CsvLayout,
	CsvTextEncoding,
	balanceLineOf,
	csvLayoutColumnCount,
	decodeTable,
	isNotBooked,
} from './csv-layout';
import {CSV_LAYOUTS} from './csv-layouts';
import {
	endsInDate,
	joinSpilled,
	looksLikeRow,
	onlyFilledColumn,
	rowsOfTable,
	withoutEmptyLines,
	withoutPendingTable,
} from './table-sample';

export type CsvLayoutRead = {
	layout: CsvLayout;
	statements: NormalizedStatement[];
	dateCheck: {written: string; date: string} | null;
	endsInAmount: boolean;
};

export type TableCell = {text: string; number: false} | {text: string; number: true; dateSystem: DateSystem};

export type CsvLayoutReadOptions = {
	owned?: boolean;
	today?: string;
};

const BYTE_ORDER_MARK = /\ufeff/g;
const TIME_OF_DAY = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:\s?[AaPp][Mm])?(?:\s?(?:Z|[+-]\d{2}:?\d{2}))?)?`;
type DatePattern = {pattern: RegExp; order: [year: number, month: number, day: number]; shortYear?: true};
const MONTH = String.raw`(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)`;
const datePattern = (source: string, order: DatePattern['order'], shortYear?: true): DatePattern => ({
	pattern: new RegExp(`^${source}${TIME_OF_DAY}$`, 'i'),
	order,
	...(shortYear ? {shortYear} : {}),
});
const DATE_PATTERNS: Record<CsvDateFormat, DatePattern> = {
	'YYYY-MM-DD': datePattern(String.raw`(\d{4})-(\d{2})-(\d{2})`, [1, 2, 3]),
	YYYYMMDD: datePattern(String.raw`(\d{4})(\d{2})(\d{2})`, [1, 2, 3]),
	'DD-MM-YYYY': datePattern(String.raw`(\d{2})-(\d{2})-(\d{4})`, [3, 2, 1]),
	'DD/MM/YYYY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{4})`, [3, 2, 1]),
	'MM/DD/YYYY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{4})`, [3, 1, 2]),
	'DD.MM.YYYY': datePattern(String.raw`(\d{1,2})\.(\d{1,2})\.(\d{4})`, [3, 2, 1]),
	'YYYY/MM/DD': datePattern(String.raw`(\d{4})/(\d{1,2})/(\d{1,2})`, [1, 2, 3]),
	'DD-MM-YY': datePattern(String.raw`(\d{1,2})-(\d{1,2})-(\d{2})`, [3, 2, 1], true),
	'DD/MM/YY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{2})`, [3, 2, 1], true),
	'MM/DD/YY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{2})`, [3, 1, 2], true),
	'DD.MM.YY': datePattern(String.raw`(\d{1,2})\.(\d{1,2})\.(\d{2})`, [3, 2, 1], true),
	'DD MMM YYYY': datePattern(String.raw`(\d{1,2})[ -]${MONTH}[ -](\d{4})`, [3, 2, 1]),
	'DD MMM YY': datePattern(String.raw`(\d{1,2})[ -]${MONTH}[ -](\d{2})`, [3, 2, 1], true),
	'YYYY.MM.DD': datePattern(String.raw`(\d{4})\.(\d{1,2})\.(\d{1,2})\.?`, [1, 2, 3]),
};
const SWAPPED_DATE_FORMATS: Partial<Record<CsvDateFormat, CsvDateFormat>> = {
	'DD/MM/YYYY': 'MM/DD/YYYY',
	'MM/DD/YYYY': 'DD/MM/YYYY',
	'DD/MM/YY': 'MM/DD/YY',
	'MM/DD/YY': 'DD/MM/YY',
};
const EARLIEST_PLAUSIBLE_DATE = '1990-01-01';
const TYPOGRAPHIC_MINUS = /\u2212/g;
const STYLED_AMOUNT =
	/^(?<open>\()?\s*(?<lead>[+-])?\s*(?:(?:[A-Z]{3}|\p{Sc})\s*)?(?<sign>[+-])?\s*(?<number>\d[\d.,'\s]*?)\s*(?:(?:[A-Z]{3}|\p{Sc})\s*)?(?<trail>-)?\s*(?<close>\))?$/u;
/** IBAN: statements print one above the table grouped in blocks of four, or compact. */
const IBAN_IN_TEXT = /\b[A-Z]{2}\d{2}(?:(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,4})?|[A-Z0-9]{11,30})\b/g;

// apps/api/docs/file-import-formats.md, "Statement file formats": a counterparty cell holding a BIC, a space and an
// IBAN is read as that IBAN.
const BIC_AND_IBAN = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\s+([A-Z]{2}\d{2}[A-Z0-9]{11,30})$/;

class RowProblem extends Error {}

class SeveralAccounts extends Error {}

type ReadRow = NormalizedRow & {iban: string | null; otherId: string | null; units: bigint; balance: Decimal | null};
type Attempt =
	{read: CsvLayoutRead} | {nearMiss: string} | {skipsRows: true} | {severalAccounts: true} | {lostEnd: true} | null;

type ReadPolicy = {
	refusal: 'atOnce' | 'afterEveryLayout';
	headerlessSeveralAccounts: 'unclaimed' | 'refused';
	skippedRows: 'unclaimedWithoutHeader' | 'refused';
	closingLineDates: 'refused' | 'refusedWithoutLineBreak';
	lineBreakExpected: boolean;
	namedBalanceRows: boolean;
	plausibleOn: string | null;
	dateCheck: boolean;
};

const BUILT_IN_POLICY: ReadPolicy = {
	refusal: 'atOnce',
	headerlessSeveralAccounts: 'unclaimed',
	skippedRows: 'unclaimedWithoutHeader',
	closingLineDates: 'refused',
	lineBreakExpected: true,
	namedBalanceRows: false,
	plausibleOn: null,
	dateCheck: false,
};

function readPolicy({owned, today}: CsvLayoutReadOptions): ReadPolicy {
	if (!owned) return BUILT_IN_POLICY;
	return {
		refusal: 'afterEveryLayout',
		headerlessSeveralAccounts: 'refused',
		skippedRows: 'refused',
		closingLineDates: 'refusedWithoutLineBreak',
		lineBreakExpected: false,
		namedBalanceRows: true,
		plausibleOn: today ?? new Date().toISOString().slice(0, 10),
		dateCheck: true,
	};
}

export function readCsvLayout(
	file: Uint8Array | TableSource,
	layouts: readonly CsvLayout[] = CSV_LAYOUTS,
	options: CsvLayoutReadOptions = {},
): CsvLayoutRead | null {
	const source = file instanceof TableSource ? file : new TableSource(file);
	const policy = readPolicy(options);
	const ordered = [
		...layouts.filter(({recognize}) => 'header' in recognize),
		...layouts.filter(({recognize}) => !('header' in recognize)),
	];
	let nearMiss: string | null = null;
	let skipsRows = false;
	let severalAccounts = false;
	let lostEnd = false;
	for (const layout of ordered) {
		const attempt = attemptLayout(source, layout, policy);
		if (!attempt) continue;
		if ('read' in attempt) return attempt.read;
		if ('skipsRows' in attempt) {
			skipsRows = true;
			continue;
		}
		if ('lostEnd' in attempt) {
			if (policy.refusal === 'atOnce') throw new ParseRefusal('parse_failed');
			lostEnd = true;
			continue;
		}
		if ('severalAccounts' in attempt) {
			if (policy.refusal === 'atOnce') throw new ParseRefusal('several_accounts');
			severalAccounts = true;
			continue;
		}
		if (policy.refusal === 'atOnce') throw new ParseRefusal('layout_not_recognized', attempt.nearMiss);
		nearMiss ??= attempt.nearMiss;
	}
	if (lostEnd) throw new ParseRefusal('parse_failed');
	if (skipsRows) throw new ParseRefusal('layout_not_mappable');
	if (severalAccounts) throw new ParseRefusal('several_accounts');
	if (nearMiss) throw new ParseRefusal('layout_not_recognized', nearMiss);
	return null;
}

function attemptLayout(source: TableSource, layout: CsvLayout, policy: ReadPolicy): Attempt {
	const {recognize} = layout;
	const skipBefore = layout.skipBefore ?? 0;
	const workbook = layout.source === 'xlsx';
	const skipAfter = layout.skipAfter ?? 0;
	const refuseSkipped = (records: readonly TableCell[][]): Attempt =>
		closingLineIsCut(source, records, layout, policy) ? {lostEnd: true} : {skipsRows: true};
	const withPendingCounted = (read: CsvLayoutRead): CsvLayoutRead => {
		if (read.statements.length > 0) read.statements[0].entriesSkipped += source.pendingRows(layout);
		return read;
	};
	const skipped = (records: readonly TableCell[][], start: number) => {
		const texts = records.map((cells) => cells.map(({text}) => text));
		const end = texts.length - skipAfter;
		const rows = texts.slice(start, end);
		const columnCount = Math.max(csvLayoutColumnCount(layout), ...rows.map(({length}) => length));
		const outside = rowsOfTable(rows, columnCount, workbook && 'header' in recognize ? recognize.header : null);
		const above = 'header' in recognize ? outside.above : outside.below;
		return (
			texts.slice(0, skipBefore).some(above) ||
			(workbook &&
				records
					.slice(0, skipBefore)
					.some(
						(cells, line) =>
							cells.length >= columnCount && looksLikeRow(texts[line]) && hasBookingDate(cells, layout),
					)) ||
			texts.slice(Math.max(start, end)).some(outside.below) ||
			records
				.slice(Math.max(start, end))
				.some((cells) => carriesOn(cells, layout) || (workbook && hasBookingDate(cells, layout)))
		);
	};
	if ('header' in recognize) {
		const expected = [...(recognize.preamble ?? []), recognize.header];
		const head = workbook ? source.records(layout) : source.head(layout, skipBefore + expected.length);
		if (!head || !expected.every((row, index) => sameCells(head[skipBefore + index], row, workbook))) return null;
		const start = skipBefore + expected.length;
		const records = workbook ? head : withSpilledText(source.records(layout), start, layout);
		if (policy.skippedRows === 'refused' && records && skipped(records, start)) return refuseSkipped(records);
		const read = records && readTable(records, start, layout, policy);
		if (read === 'severalAccounts') return {severalAccounts: true};
		if (records && lostItsEnd(source, records, start, layout, policy, read)) return {lostEnd: true};
		return read ? {read: withPendingCounted(read)} : {nearMiss: layout.id};
	}
	const first = (workbook ? source.records(layout) : source.head(layout, skipBefore + 1))?.[skipBefore];
	if (!first) return null;
	// XLSX: a workbook does not store the empty cells at a row's end, so its first row may be narrower.
	const width = rowWidth(first, workbook);
	if (workbook ? width > recognize.columnCount : width !== recognize.columnCount) return null;
	const records = source.records(layout);
	if (!records) return null;
	if (skipped(records, skipBefore)) return policy.skippedRows === 'refused' ? refuseSkipped(records) : null;
	const read = readTable(records, skipBefore, layout, policy);
	if (read === 'severalAccounts')
		return policy.headerlessSeveralAccounts === 'refused' ? {severalAccounts: true} : null;
	if (lostItsEnd(source, records, skipBefore, layout, policy, read)) return {lostEnd: true};
	return read ? {read: withPendingCounted(read)} : null;
}

function withSpilledText(records: TableCell[][] | null, start: number, layout: CsvLayout): TableCell[][] | null {
	if (!layout.textSpills || !records) return records;
	const last = csvLayoutColumnCount(layout) - 1;
	const afterMoney = Math.max(...moneyColumns(layout)) + 1;
	const spills = (row: readonly TableCell[], line: number) => line >= start && row.length > last + 1;
	const unclear = (row: readonly TableCell[]) => {
		const wholeAmount = moneyColumns(layout).some(
			(column) => /\d/.test(row[column].text) && !row[column].text.includes(layout.decimalMark),
		);
		return row.some(
			(cell, column) =>
				balanceLineOf(cell.text) !== null ||
				(column >= afterMoney &&
					(wholeAmount || !/^\d+$/.test(cell.text.trim())) &&
					readsAsAmount(cell, layout)),
		);
	};
	if (records.some((row, line) => spills(row, line) && unclear(row))) return null;
	return records.map((row, line) =>
		spills(row, line)
			? [...row.slice(0, last), {text: joinSpilled(row.slice(last).map(({text}) => text)), number: false}]
			: row,
	);
}

function readsAsAmount(cell: TableCell, layout: CsvLayout): boolean {
	try {
		parseAmount(cell, layout, true);
		return true;
	} catch (error) {
		if (error instanceof RowProblem) return false;
		throw error;
	}
}

type TableRecords = {records: TableCell[][]; pendingRows: number};

export class TableSource {
	private readonly texts = new Map<CsvTextEncoding, string | null>();
	private replacedText?: string;
	private readonly closed = new Map<string, boolean>();
	private readonly parsed = new Map<string, TableRecords | null>();
	private cells?: TableRecords | null;

	constructor(
		private readonly bytes: Uint8Array,
		private sheet?: WorkbookSheet | null,
	) {}

	head(layout: CsvLayout, rows: number): TableCell[][] | null {
		if (layout.source === 'xlsx') return null;
		const dialect = {delimiter: layout.delimiter, quote: layout.quote};
		const text = this.text(layout.encoding);
		if (text !== null && this.closes(text, layout.encoding, dialect)) return firstRecords(text, dialect, rows);
		this.replacedText ??= new TextDecoder('utf-8').decode(this.bytes);
		return this.closes(this.replacedText, 'replaced', dialect)
			? firstRecords(this.replacedText, dialect, rows)
			: null;
	}

	records(layout: CsvLayout): TableCell[][] | null {
		return this.table(layout)?.records ?? null;
	}

	pendingRows(layout: CsvLayout): number {
		return this.table(layout)?.pendingRows ?? 0;
	}

	private table(layout: CsvLayout): TableRecords | null {
		if (layout.source === 'xlsx') return this.workbookTable();
		const key = dialectKey(layout.encoding, layout);
		if (!this.parsed.has(key)) {
			const text = this.text(layout.encoding);
			let table: TableRecords | null = null;
			try {
				table =
					text === null
						? null
						: withoutPendingTable(
								withoutEmptyLines(
									toCells(readCsv(text, {delimiter: layout.delimiter, quote: layout.quote})),
								),
							);
			} catch {
				table = null;
			}
			this.parsed.set(key, table);
		}
		return this.parsed.get(key)!;
	}

	endsWithLineBreak(layout: CsvLayout): boolean | null {
		const text = layout.source === 'xlsx' ? null : this.text(layout.encoding);
		return text === null ? null : endsWithLineBreak(text);
	}

	workbook(): WorkbookSheet | null {
		if (this.sheet === undefined) this.sheet = readWorkbook(this.bytes);
		return this.sheet;
	}

	private workbookTable(): TableRecords | null {
		if (this.cells === undefined) {
			const sheet = this.workbook();
			this.cells = sheet && withoutPendingTable(workbookCells(sheet));
		}
		return this.cells;
	}

	private text(encoding: CsvTextEncoding): string | null {
		if (!this.texts.has(encoding)) this.texts.set(encoding, decodeTable(this.bytes, encoding));
		return this.texts.get(encoding)!;
	}

	private closes(text: string, encoding: CsvTextEncoding | 'replaced', dialect: CsvDialect): boolean {
		const key = dialectKey(encoding, dialect);
		if (!this.closed.has(key)) this.closed.set(key, closesQuotes(text, dialect));
		return this.closed.get(key)!;
	}
}

function dialectKey(encoding: CsvTextEncoding | 'replaced', {delimiter, quote}: CsvDialect): string {
	return JSON.stringify([encoding, delimiter, quote]);
}

function firstRecords(text: string, dialect: CsvDialect, rows: number): TableCell[][] {
	for (let limit = rows; ; limit *= 2) {
		const records = readCsv(text, dialect, limit);
		const kept = withoutEmptyLines(toCells(records));
		if (kept.length >= rows || records.length < limit) return kept.slice(0, rows);
	}
}

function workbookCells({rows, dateSystem}: WorkbookSheet): TableCell[][] {
	return rows.map((row) =>
		trimRow(
			row.map((cell): TableCell =>
				cell?.type === 'number'
					? {text: cell.value, number: true, dateSystem}
					: {text: cell?.value ?? '', number: false},
			),
		),
	);
}

function toCells(records: string[][]): TableCell[][] {
	return records.map((record) => record.map((text) => ({text, number: false})));
}

function trimRow(row: TableCell[]): TableCell[] {
	let width = row.length;
	while (width > 0 && row[width - 1].text.trim() === '') width--;
	return row.slice(0, width);
}

function rowWidth(row: readonly TableCell[], workbook: boolean): number {
	return workbook ? trimRow([...row]).length : row.length;
}

function sameCells(actual: readonly TableCell[] | undefined, expected: readonly string[], workbook: boolean): boolean {
	if (!actual) return false;
	const fold = (cell: string) => cell.replace(BYTE_ORDER_MARK, '').trim().toLowerCase();
	const texts = actual.map(({text}) => text);
	const wanted = workbook ? trimRow(expected.map((text) => ({text, number: false}))).map(({text}) => text) : expected;
	const cells = workbook ? trimRow([...actual]).map(({text}) => text) : texts;
	return cells.length === wanted.length && cells.every((cell, index) => fold(cell) === fold(wanted[index]));
}

function readTable(
	records: readonly TableCell[][],
	start: number,
	layout: CsvLayout,
	policy: ReadPolicy,
): CsvLayoutRead | 'severalAccounts' | null {
	const end = records.length - (layout.skipAfter ?? 0);
	if (end < start) return null;
	const groups = withContinuations(records.slice(start, end), layout);
	const pending = (cells: readonly TableCell[]) =>
		isNotBooked(
			cells.map(({text}) => text),
			layout,
		);
	const width = rowWidthOf(groups.map(([row]) => row));
	const entries = groups.filter((lines) => !lines.some(pending) || !fitsRow(lines[0], layout, width));
	const named = policy.namedBalanceRows ? entries.filter(([row]) => namedBalance(row, layout)) : [];
	const body = entries.filter((lines) => !named.includes(lines));
	const balances = balancesAround(groups, named, layout);
	if (!balances) return null;
	const statements = readRows(body, balances, records.slice(0, layout.skipBefore ?? 0), layout, width);
	if (!statements || statements === 'severalAccounts') return statements;
	if (policy.plausibleOn !== null && !plausible(statements, policy.plausibleOn)) return null;
	if (statements.length > 0) statements[0].entriesSkipped = groups.length - entries.length;
	return {
		layout,
		statements,
		dateCheck: policy.dateCheck
			? dateCheck(
					body.map(([row]) => row),
					layout,
				)
			: null,
		endsInAmount:
			end === records.length &&
			groups.at(-1)?.length === 1 &&
			body.at(-1) === groups.at(-1) &&
			endsInMoneyColumn(records.at(-1), layout),
	};
}

function endsInMoneyColumn(line: readonly TableCell[] | undefined, layout: CsvLayout): boolean {
	return line !== undefined && moneyColumns(layout).includes(line.length - 1);
}

function withContinuations(lines: readonly TableCell[][], layout: CsvLayout): TableCell[][][] {
	const groups: TableCell[][][] = [];
	for (const line of lines) {
		const group = groups.at(-1);
		const sameWidth = layout.source === 'xlsx' || line.length === group?.[0].length;
		if (group && sameWidth && carriesOn(line, layout)) group.push(line);
		else groups.push([line]);
	}
	return groups;
}

function carriesOn(line: readonly TableCell[], {continuationColumn}: CsvLayout): boolean {
	return continuationColumn !== undefined && onlyFilledColumn(line.map(({text}) => text)) === continuationColumn;
}

/** BancoPosta: leaves the value date of its balance lines empty. */
function namedBalance(cells: readonly TableCell[], layout: CsvLayout): BalanceLine | null {
	const filled = (column: number | undefined) => column !== undefined && (cells[column]?.text ?? '').trim() !== '';
	if (layout.valueDate !== layout.bookingDate && filled(layout.valueDate)) return null;
	const otherParty = layout.counterpartyName ?? [];
	const textColumns = [
		...layout.description,
		...(typeof otherParty === 'number' ? [otherParty] : Object.values(otherParty)),
	].filter(filled);
	const [name = null, ...others] = new Set(
		textColumns.length > 0
			? textColumns.map((column) => balanceLineOf(cells[column].text))
			: cells.map(({text}) => balanceLineOf(text)).filter((line) => line !== null),
	);
	return others.length === 0 ? name : null;
}

type Balances = {opening: TableCell[]; closing: TableCell[]};

function balancesAround(
	groups: readonly TableCell[][][],
	named: readonly TableCell[][][],
	layout: CsvLayout,
): Balances | 'none' | null {
	if (named.length === 0) return 'none';
	if (named.length !== 2 || named[0] !== groups[0] || named[1] !== groups[groups.length - 1]) return null;
	if (named.some(({length}) => length > 1)) return null;
	const lines = named.map(([line]) => line);
	const opening = lines.find((line) => namedBalance(line, layout) === 'opening');
	const closing = lines.find((line) => namedBalance(line, layout) === 'closing');
	return opening && closing ? {opening, closing} : null;
}

function plausible(statements: readonly NormalizedStatement[], today: string): boolean {
	const rows = statements.flatMap(({rows}) => rows);
	const latest = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
	return (
		rows.length > 0 &&
		rows.some(({amount}) => /[1-9]/.test(amount)) &&
		rows.every((row) =>
			[row.bookingDate, row.valueDate, row.transactionDate].every(
				(date) => date === null || (date >= EARLIEST_PLAUSIBLE_DATE && date <= latest),
			),
		)
	);
}

function dateCheck(body: readonly TableCell[][], layout: CsvLayout): CsvLayoutRead['dateCheck'] {
	const swapped = SWAPPED_DATE_FORMATS[layout.dateFormat];
	if (!swapped) return null;
	const columns = [layout.bookingDate, layout.valueDate, layout.transactionDate].filter(
		(column): column is number => column !== undefined,
	);
	let example: CsvLayoutRead['dateCheck'] = null;
	for (const cells of body) {
		for (const column of columns) {
			const cell = cells[column];
			const written = cell?.text.trim();
			if (!cell || cell.number || !written) continue;
			const date = tryParseDate(written, layout.dateFormat);
			const other = tryParseDate(written, swapped);
			if (!date || !other) return null;
			if (!example && date !== other) example = {written, date};
		}
	}
	return example;
}

function readRows(
	body: readonly TableCell[][][],
	balances: Balances | 'none',
	above: readonly TableCell[][],
	layout: CsvLayout,
	width: RowWidth,
): NormalizedStatement[] | 'severalAccounts' | null {
	const records = body.map(([row]) => row);
	let rows: ReadRow[];
	try {
		const lineIban = layout.accountIbanLine === undefined ? null : ibanOnLine(above[layout.accountIbanLine]);
		const stated = balances === 'none' ? [] : [balances.opening, balances.closing].map(unpiped);
		const debitsNegative = writesDebitsNegative(records, layout);
		if (debitsNegative && !writesDebitsNegative(stated, layout)) throw new RowProblem();
		const read = (lines: readonly TableCell[][]) => readRow(lines, layout, lineIban, debitsNegative, width);
		rows = body.map(read);
		if (stated.length > 0) {
			const [opening, closing] = stated.map((line) => read([line]));
			if (
				!balancesAfter(
					opening.units,
					rows.map(({units}) => units),
					closing.units,
				) ||
				new Set([opening, closing, ...rows].map(accountKey)).size > 1
			) {
				throw new RowProblem();
			}
		}
		const {oneAccountColumn} = layout;
		if (
			oneAccountColumn !== undefined &&
			new Set(
				[...records, ...stated].map((cells) => (cells[oneAccountColumn]?.text ?? '').trim()).filter(Boolean),
			).size > 1
		) {
			throw new SeveralAccounts();
		}
	} catch (error) {
		if (error instanceof SeveralAccounts) return 'severalAccounts';
		if (error instanceof RowProblem) return null;
		throw error;
	}
	const groups = new Map<string, ReadRow[]>();
	for (const row of rows) {
		const key = accountKey(row);
		const group = groups.get(key);
		if (group) group.push(row);
		else groups.set(key, [row]);
	}
	const order = layout.balance ? balanceOrder([...groups.values()]) : 'file';
	if (!order) return null;
	return [...groups.values()].map((group) => ({
		format: 'csv',
		layout: layout.id,
		accountIban: group[0].iban,
		accountOtherId: group[0].otherId,
		bank: group[0].iban || group[0].otherId ? null : layout.bank,
		servicerBic: null,
		accountCurrency: group[0].currency,
		sequenceNumber: null,
		entriesSkipped: 0,
		openingBalance: null,
		closingBalance: null,
		rows: (order === 'reversed' ? [...group].reverse() : group).map(
			({iban: _iban, otherId: _otherId, units: _units, balance: _balance, ...row}) => row,
		),
	}));
}

function accountKey({iban, otherId, currency}: ReadRow): string {
	return JSON.stringify([iban, otherId, currency]);
}

/** BancoPosta: the public sample has a stray `|` in the cells of its balance lines. */
function unpiped(line: readonly TableCell[]): TableCell[] {
	return line.map((cell) => ({...cell, text: cell.text.replaceAll('|', '')}));
}

function ibanOnLine(line: readonly TableCell[] | undefined): string {
	const ibans = new Set(
		(line ?? []).flatMap(({text}) =>
			[...text.toUpperCase().matchAll(IBAN_IN_TEXT)].flatMap(([match]) => normalizeIban(match) ?? []),
		),
	);
	if (ibans.size !== 1) throw new RowProblem();
	return [...ibans][0];
}

function balanceOrder(groups: readonly ReadRow[][]): 'file' | 'reversed' | null {
	const follows = (group: readonly ReadRow[]) =>
		runningBalanceHolds(group.map(({units, balance}) => ({units, balance: balance!.units})));
	if (groups.every(follows)) return 'file';
	if (groups.every((group) => follows([...group].reverse()))) return 'reversed';
	return null;
}

function writesDebitsNegative(records: readonly TableCell[][], layout: CsvLayout): boolean {
	const {amount} = layout;
	if (amount.kind !== 'debitCredit') return false;
	return records.every((row) => {
		const cell = row[amount.debitColumn];
		return !cell || cell.text.trim() === '' || parseAmount(cell, layout, true).units <= 0n;
	});
}

/**
 * XLSX: a workbook does not store the empty cells at a row's end. Sparda-Bank and mBank end text rows in more empty
 * cells than the header has.
 */
function fitsRow(row: readonly TableCell[], layout: CsvLayout, width: RowWidth): boolean {
	const columns = csvLayoutColumnCount(layout);
	if (layout.source === 'xlsx') return trimRow([...row]).length <= columns;
	if (row.length <= columns) return row.length === columns;
	const {recognize} = layout;
	const header = 'header' in recognize ? recognize.header : null;
	return (
		row.length === width.common &&
		trimRow([...row]).length <= columns &&
		(width.rows > 1 || (!!header && header[header.length - 1].trim() !== ''))
	);
}

type RowWidth = {common: number | null; rows: number};

function rowWidthOf(rows: readonly (readonly TableCell[])[]): RowWidth {
	const widths = new Set(rows.map(({length}) => length));
	return {common: widths.size === 1 ? [...widths][0] : null, rows: rows.length};
}

const YEARLESS_DATE = /^\d{1,2}[./-]\d{1,2}\.?$/;

function readRow(
	[row, ...continuations]: readonly TableCell[][],
	layout: CsvLayout,
	lineIban: string | null,
	debitsNegative: boolean,
	width: RowWidth,
): ReadRow {
	const {recognize} = layout;
	const columns = csvLayoutColumnCount(layout);
	const workbook = layout.source === 'xlsx';
	if (!fitsRow(row, layout, width)) throw new RowProblem();
	const cells = workbook ? Array.from({length: columns}, (_, index) => row[index] ?? {text: '', number: false}) : row;
	const cell = (column: number) => cells[column].text.trim();
	const textCell = (column: number) => (layout.formulaGuard ? unguardFormula(cell(column)).trim() : cell(column));
	const optional = (column: number | undefined) => (column === undefined ? null : cell(column) || null);
	const optionalText = (column: number | undefined) => (column === undefined ? null : textCell(column) || null);
	const date = (column: number | undefined) => (column === undefined ? null : readDate(cells[column], layout));
	const optionalDate = (column: number | undefined) =>
		column === undefined || cell(column) === '' ? null : date(column);

	if (layout.yearlessSettlementDate !== undefined && !YEARLESS_DATE.test(cell(layout.yearlessSettlementDate))) {
		throw new RowProblem();
	}
	let iban: string | null = lineIban;
	let otherId: string | null = null;
	if (layout.accountIban !== undefined && layout.accountIbanMayBeBlank && cell(layout.accountIban) === '') {
		if (layout.accountNameColumn !== undefined) {
			otherId = textCell(layout.accountNameColumn).slice(0, MAX_ACCOUNT_OTHER_ID_LENGTH).trim() || null;
		}
	} else if (layout.accountIban !== undefined) {
		iban = normalizeIban(cell(layout.accountIban));
		if (!iban) throw new RowProblem();
		if (
			!('header' in recognize) &&
			recognize.accountBankCodes &&
			!recognize.accountBankCodes.includes(iban.slice(4, 8))
		) {
			throw new RowProblem();
		}
	}
	const currency = 'fixed' in layout.currency ? layout.currency.fixed : cell(layout.currency.column);
	if (!CURRENCY_CODE.test(currency)) throw new RowProblem();
	if (moneyColumns(layout).some((column) => namesOtherCurrency(cells[column], currency))) throw new RowProblem();

	const amount = readAmount(cells, layout, debitsNegative);
	const stated = layout.balance ? parseAmount(cells[layout.balance.column], layout, true) : null;
	const balance =
		stated && layout.balance?.when === 'before'
			? {units: stated.units + amount.units, scale: stated.scale}
			: stated;
	const description = layout.description
		.flatMap((column) => [
			textCell(column),
			...(column === layout.continuationColumn ? continuations.map((line) => line[column].text.trim()) : []),
		])
		.filter(Boolean)
		.join(' ');

	return {
		iban,
		otherId,
		units: amount.units,
		balance,
		bookingDate: date(layout.bookingDate),
		valueDate: optionalDate(layout.valueDate),
		transactionDate: optionalDate(layout.transactionDate),
		amount: formatUnits(amount.units, amountScale(amount)),
		creditDebitIndicator: amount.units < 0n ? 'DBIT' : 'CRDT',
		currency,
		balanceAfter: balance && formatUnits(balance.units, amountScale(balance, amount)),
		bankReference: null,
		counterpartyName: optionalText(sideOf(layout.counterpartyName, amount.units)),
		counterpartyIban: counterpartyIban(optional(sideOf(layout.counterpartyIban, amount.units))),
		remittanceInformation: null,
		description: description || null,
		bankTransactionCode: optional(layout.bankTransactionCode),
		bankTransactionSubCode: null,
		referenceNumber: null,
	};
}

function moneyColumns(layout: CsvLayout): number[] {
	const {amount} = layout;
	const columns = amount.kind === 'debitCredit' ? [amount.debitColumn, amount.creditColumn] : [amount.column];
	return layout.balance ? [...columns, layout.balance.column] : columns;
}

function namesOtherCurrency(cell: TableCell | undefined, currency: string): boolean {
	if (!cell || cell.number) return false;
	const code = /(?:^|[^A-Z])([A-Z]{3})(?![A-Z])/.exec(cell.text.trim())?.[1];
	return code !== undefined && code !== currency;
}

function sideOf(column: number | CsvByDirection | undefined, units: bigint): number | undefined {
	if (column === undefined || typeof column === 'number') return column;
	return units < 0n ? column.moneyOut : column.moneyIn;
}

function readAmount(cells: readonly TableCell[], layout: CsvLayout, debitsNegative: boolean): Decimal {
	const {amount} = layout;
	if (amount.kind === 'signed') return parseAmount(cells[amount.column], layout, true);
	if (amount.kind === 'positiveOut') {
		const {units, scale} = parseAmount(cells[amount.column], layout, true);
		return {units: -units, scale};
	}
	if (amount.kind === 'direction') {
		const unsigned = parseAmount(cells[amount.column], layout, false);
		const direction = cells[amount.directionColumn].text.trim();
		if (direction !== amount.debit.trim() && direction !== amount.credit.trim()) throw new RowProblem();
		return direction === amount.debit.trim() ? {...unsigned, units: -unsigned.units} : unsigned;
	}
	const read = (cell: TableCell) => (cell.text.trim() === '' ? null : parseAmount(cell, layout, true));
	const debit = read(cells[amount.debitColumn]);
	const credit = read(cells[amount.creditColumn]);
	const filled = [debit, credit].filter((value) => value !== null && value.units !== 0n);
	if (filled.length > 1 || (debit === null && credit === null)) throw new RowProblem();
	if (debit && debit.units !== 0n) {
		return {units: debitsNegative ? debit.units : -debit.units, scale: debit.scale};
	}
	return credit ?? {units: 0n, scale: debit!.scale};
}

function parseAmount(cell: TableCell, layout: CsvLayout, signed: boolean): Decimal {
	// XLSX: a leading apostrophe marks a number kept as text (Crédit Agricole Italia).
	const text = cell.text.trim().replace(/^'/, '').replace(TYPOGRAPHIC_MINUS, '-');
	if (cell.number) {
		const amount = parseWorkbookNumber(text);
		if (!amount || (!signed && amount.units < 0n)) throw new RowProblem();
		return amount;
	}
	if (!layout.amountStyle) {
		const amount = signed || !/^[+-]/.test(text) ? parseDecimal(text, layout.decimalMark) : null;
		if (!amount) throw new RowProblem();
		return amount;
	}
	const parts = STYLED_AMOUNT.exec(text)?.groups;
	if (!parts || !parts.open !== !parts.close || (parts.lead && parts.sign)) throw new RowProblem();
	const sign = parts.lead ?? parts.sign;
	const negatives = [sign === '-', !!parts.trail, !!parts.open].filter(Boolean).length;
	if (negatives > 1 || (sign === '+' && negatives > 0) || (!signed && (sign || negatives > 0))) {
		throw new RowProblem();
	}
	const amount = parseDecimal(ungroup(parts.number, layout), layout.decimalMark);
	if (!amount) throw new RowProblem();
	return negatives === 1 ? {...amount, units: -amount.units} : amount;
}

function ungroup(number: string, layout: CsvLayout): string {
	const separator = layout.amountStyle?.thousandsSeparator ?? null;
	const decimal = layout.decimalMark;
	const [whole, ...fraction] = number.split(decimal);
	if (fraction.length > 1) throw new RowProblem();
	const groups = thousandsGroups(whole, separator);
	if (groups.length > 1 && !groups.every((group, index) => (index === 0 ? /^\d{1,3}$/ : /^\d{3}$/).test(group))) {
		throw new RowProblem();
	}
	return [groups.join(''), ...fraction].join(decimal);
}

function thousandsGroups(whole: string, separator: string | null): string[] {
	if (separator === ' ') return whole.split(/[\s\u00a0\u202f]/);
	if (separator) return whole.split(separator);
	return [whole];
}

function readDate(cell: TableCell, layout: CsvLayout): string {
	const date = dateOf(cell, layout);
	if (!date) throw new RowProblem();
	return date;
}

function dateOf(cell: TableCell, layout: CsvLayout): string | null {
	return cell.number
		? serialDate(Number(cell.text), cell.dateSystem)
		: tryParseDate(cell.text.trim(), layout.dateFormat);
}

function lostItsEnd(
	source: TableSource,
	records: readonly TableCell[][],
	start: number,
	layout: CsvLayout,
	policy: ReadPolicy,
	read: CsvLayoutRead | null,
): boolean {
	if (!layout.skipAfter) {
		if (source.endsWithLineBreak(layout) !== false || !lineBreakExpected(layout, policy)) return false;
		return read ? read.endsInAmount : onlyLastAmountUnread(records, start, layout, policy);
	}
	if (!read) return false;
	if (policy.closingLineDates === 'refused') {
		return records
			.slice(-layout.skipAfter)
			.some((line) => DIGITS_OF_DATE.test(line[layout.bookingDate]?.text.trim() ?? ''));
	}
	return closingLineIsCut(source, records, layout, policy);
}

function lineBreakExpected(layout: CsvLayout, policy: ReadPolicy): boolean {
	return policy.lineBreakExpected || layout.endsWithLineBreak === true;
}

function closingLineIsCut(
	source: TableSource,
	records: readonly TableCell[][],
	layout: CsvLayout,
	policy: ReadPolicy,
): boolean {
	const lastLine = layout.skipAfter ? records.at(-1) : undefined;
	return (
		lastLine !== undefined &&
		source.endsWithLineBreak(layout) === false &&
		(lineBreakExpected(layout, policy) || holdsDateOrItsStart(lastLine, layout))
	);
}

function onlyLastAmountUnread(
	records: readonly TableCell[][],
	start: number,
	layout: CsvLayout,
	policy: ReadPolicy,
): boolean {
	const read = endsInMoneyColumn(records.at(-1), layout) && readTable(records.slice(0, -1), start, layout, policy);
	return typeof read === 'object' && read !== null;
}

function holdsDateOrItsStart(line: readonly TableCell[], layout: CsvLayout): boolean {
	return (
		hasBookingDate(line, layout) ||
		endsInDate(
			line.map(({text}) => text),
			layout.bookingDate,
			layout.dateFormat.includes('MMM') ? ' -' : layout.dateFormat,
		)
	);
}

function hasBookingDate(cells: readonly TableCell[], layout: CsvLayout): boolean {
	const cell = cells[layout.bookingDate];
	return cell !== undefined && dateOf(cell, layout) !== null;
}

function tryParseDate(text: string, format: CsvDateFormat): string | null {
	const {pattern, order, shortYear} = DATE_PATTERNS[format];
	const parts = pattern.exec(text);
	if (!parts) return null;
	let year = parts[order[0]];
	if (shortYear) {
		const full = 2000 + Number(year);
		year = String(full > new Date().getUTCFullYear() + 1 ? full - 100 : full);
	}
	const month = MONTH_NUMBERS[parts[order[1]].toLowerCase()] ?? parts[order[1]];
	const date = `${year}-${month.padStart(2, '0')}-${parts[order[2]].padStart(2, '0')}`;
	return isCalendarDate(date) ? date : null;
}

function counterpartyIban(value: string | null): string | null {
	const withBic = BIC_AND_IBAN.exec(value?.trim().toUpperCase() ?? '');
	if (withBic) {
		const iban = normalizeIban(withBic[1]);
		if (!iban) throw new RowProblem();
		return iban;
	}
	const compact = value?.replace(/\s+/g, '').toUpperCase();
	if (!compact || /^\d+$/.test(compact)) return null;
	const iban = normalizeIban(compact);
	if (!iban) throw new RowProblem();
	return iban;
}
