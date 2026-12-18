import {unguardFormula} from '../../banking/export/wisp-export-header';
import {normalizeIban} from '../../banking/own-transfer/iban';
import {readCsv} from './csv';
import {
	BalanceLine,
	CsvByDirection,
	CsvDateFormat,
	CsvLayout,
	CsvTextEncoding,
	PENDING_SUFFIXES,
	balanceLineOf,
	csvLayoutColumnCount,
	decodeTable,
	isPendingWord,
} from './csv-layout';
import {CSV_LAYOUTS} from './csv-layouts';
import {type DateSystem, isCalendarDate, serialDate} from './dates';
import {Decimal, amountScale, formatUnits, parseDecimal} from './decimal';
import {MAX_ACCOUNT_OTHER_ID_LENGTH, NormalizedRow, NormalizedStatement, ParseRefusal} from './parse-result';
import {joinSpilled, looksLikeRow, onlyFilledColumn, rowsOfTable, withoutEmptyLines} from './table-sample';
import {type XlsxSheet, isXlsx, readFirstSheet} from './xlsx';
import {isZip} from './zip-reader';

export type CsvLayoutRead = {
	layout: CsvLayout;
	statements: NormalizedStatement[];
	/**
	 * Owner's layouts only: when every date of the file reads both day first and month first, one date as written
	 * and as read, so the owner can check it. Null otherwise.
	 */
	dateCheck: {written: string; date: string} | null;
};

/** A workbook's number cell carries the date system its day serials count in. */
export type TableCell = {text: string; number: false} | {text: string; number: true; dateSystem: DateSystem};

export type CsvLayoutReadOptions = {
	owned?: boolean;
	today?: string;
};

const BYTE_ORDER_MARK = /\ufeff/g;
const CURRENCY = /^[A-Z]{3}$/;
/** A time of day after the date, with seconds, AM or PM, and a UTC offset (`Z`, `+0000`, `+01:00`) as written. */
const TIME_OF_DAY = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:\s?[AaPp][Mm])?(?:\s?(?:Z|[+-]\d{2}:?\d{2}))?)?`;
type DatePattern = {pattern: RegExp; order: [year: number, month: number, day: number]; shortYear?: true};
const MONTH = String.raw`(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)`;
const MONTH_NUMBERS: Record<string, string> = {
	jan: '01',
	feb: '02',
	mar: '03',
	apr: '04',
	may: '05',
	jun: '06',
	jul: '07',
	aug: '08',
	sep: '09',
	sept: '09',
	oct: '10',
	nov: '11',
	dec: '12',
};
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
/** An amount with an optional currency symbol or code around it, and a sign, parentheses or a trailing minus. */
const STYLED_AMOUNT =
	/^(?<open>\()?\s*(?<lead>[+-])?\s*(?:(?:[A-Z]{3}|\p{Sc})\s*)?(?<sign>[+-])?\s*(?<number>\d[\d.,'\s]*?)\s*(?:(?:[A-Z]{3}|\p{Sc})\s*)?(?<trail>-)?\s*(?<close>\))?$/u;
/** A grouped IBAN (blocks of four) or a compact one, as statements print it above the table. */
const IBAN_IN_TEXT = /\b[A-Z]{2}\d{2}(?:(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,4})?|[A-Z0-9]{11,30})\b/g;

/** A BIC (8 or 11 characters), a space and an IBAN written compact. */
const BIC_AND_IBAN = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\s+([A-Z]{2}\d{2}[A-Z0-9]{11,30})$/;

class RowProblem extends Error {}

class SeveralAccounts extends Error {}

type ReadRow = NormalizedRow & {iban: string | null; otherId: string | null; units: bigint; balance: Decimal | null};
type Attempt = {read: CsvLayoutRead} | {nearMiss: string} | {skipsRows: true} | {severalAccounts: true} | null;

export function readCsvLayout(
	bytes: Uint8Array,
	layouts: readonly CsvLayout[] = CSV_LAYOUTS,
	options: CsvLayoutReadOptions = {},
): CsvLayoutRead | null {
	const source = new TableSource(bytes);
	const ordered = [
		...layouts.filter(({recognize}) => 'header' in recognize),
		...layouts.filter(({recognize}) => !('header' in recognize)),
	];
	let nearMiss: string | null = null;
	let skipsRows = false;
	let severalAccounts = false;
	for (const layout of ordered) {
		const attempt = attemptLayout(source, layout, options);
		if (!attempt) continue;
		if ('read' in attempt) return attempt.read;
		if ('skipsRows' in attempt) {
			skipsRows = true;
			continue;
		}
		if ('severalAccounts' in attempt) {
			if (!options.owned) throw new ParseRefusal('several_accounts');
			severalAccounts = true;
			continue;
		}
		if (!options.owned) throw new ParseRefusal('layout_not_recognized', attempt.nearMiss);
		nearMiss ??= attempt.nearMiss;
	}
	// Rows a layout would skip are the refusal to name, before a layout whose rows do not read.
	if (skipsRows) throw new ParseRefusal('layout_not_mappable');
	if (severalAccounts) throw new ParseRefusal('several_accounts');
	if (nearMiss) throw new ParseRefusal('layout_not_recognized', nearMiss);
	return null;
}

function attemptLayout(source: TableSource, layout: CsvLayout, options: CsvLayoutReadOptions): Attempt {
	const {recognize} = layout;
	const skipBefore = layout.skipBefore ?? 0;
	const workbook = layout.source === 'xlsx';
	const skipAfter = layout.skipAfter ?? 0;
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
		const head = workbook ? source.workbookRows() : source.head(layout, skipBefore + expected.length);
		if (!head || !expected.every((row, index) => sameCells(head[skipBefore + index], row, workbook))) return null;
		const start = skipBefore + expected.length;
		const records = workbook ? head : withSpilledText(source.records(layout), start, layout);
		if (options.owned && records && skipped(records, start)) return {skipsRows: true};
		const read = records && readTable(records, start, layout, options);
		if (read === 'severalAccounts') return {severalAccounts: true};
		return read ? {read} : {nearMiss: layout.id};
	}
	const records = workbook ? source.workbookRows() : source.records(layout);
	const first = records?.[skipBefore];
	if (!records || !first) return null;
	// A workbook does not store the empty cells at a row's end, so its first row may be narrower.
	const width = rowWidth(first, workbook);
	if (workbook ? width > recognize.columnCount : width !== recognize.columnCount) return null;
	// A built-in layout without a header claims only a file it reads whole; an owned one reads the owner's own files.
	if (skipped(records, skipBefore)) return options.owned ? {skipsRows: true} : null;
	const read = readTable(records, skipBefore, layout, options);
	if (read === 'severalAccounts') return options.owned ? {severalAccounts: true} : null;
	return read ? {read} : null;
}

/**
 * Null when a joined row could hide what it is: a balance line, named in a cell of its own, or a row an unquoted
 * delimiter shifts, its amount moved right.
 */
function withSpilledText(records: TableCell[][] | null, start: number, layout: CsvLayout): TableCell[][] | null {
	if (!layout.textSpills || !records) return records;
	const last = csvLayoutColumnCount(layout) - 1;
	const afterMoney = Math.max(...moneyColumns(layout)) + 1;
	const spills = (row: readonly TableCell[], line: number) => line >= start && row.length > last + 1;
	const unclear = (row: readonly TableCell[]) => {
		// Spilled text may hold a bare number, such as a reference, which is no amount when the amount cell writes
		// decimals: what a delimiter moves there from a text is a piece of that text.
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

/** Text lines whose every cell is empty (a line padded with delimiters) are no lines, as blank lines are not. */
class TableSource {
	private readonly texts = new Map<CsvTextEncoding, string | null>();
	private sheet?: TableCell[][] | null;
	private readonly parsed = new Map<string, TableCell[][] | null>();

	constructor(private readonly bytes: Uint8Array) {}

	/** The first rows for comparing a header: decoded leniently, so a near miss is still recognised as one. */
	head(layout: CsvLayout, rows: number): TableCell[][] | null {
		if (layout.source === 'xlsx') return null;
		const records = this.records(layout);
		if (records) return records.slice(0, rows);
		try {
			const text = new TextDecoder('utf-8').decode(this.bytes);
			return withoutEmptyLines(toCells(readCsv(text, {delimiter: layout.delimiter, quote: layout.quote}))).slice(
				0,
				rows,
			);
		} catch {
			return null;
		}
	}

	records(layout: CsvLayout): TableCell[][] | null {
		if (layout.source === 'xlsx') return null;
		const key = JSON.stringify([layout.encoding, layout.delimiter, layout.quote]);
		if (!this.parsed.has(key)) {
			if (!this.texts.has(layout.encoding))
				this.texts.set(layout.encoding, decodeTable(this.bytes, layout.encoding));
			const text = this.texts.get(layout.encoding)!;
			let records: TableCell[][] | null = null;
			try {
				records =
					text === null
						? null
						: withoutEmptyLines(toCells(readCsv(text, {delimiter: layout.delimiter, quote: layout.quote})));
			} catch {
				records = null;
			}
			this.parsed.set(key, records);
		}
		return this.parsed.get(key)!;
	}

	workbookRows(): TableCell[][] | null {
		if (this.sheet === undefined) {
			this.sheet = isZip(this.bytes) && isXlsx(this.bytes) ? workbookCells(readFirstSheet(this.bytes)) : null;
		}
		return this.sheet;
	}
}

function workbookCells({rows, dateSystem}: XlsxSheet): TableCell[][] {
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
	options: CsvLayoutReadOptions,
): CsvLayoutRead | 'severalAccounts' | null {
	const end = records.length - (layout.skipAfter ?? 0);
	if (end < start) return null;
	const groups = withContinuations(records.slice(start, end), layout);
	const pending = (cells: readonly TableCell[]) =>
		[layout.pendingColumn, layout.yearlessSettlementDate].some(
			(column) => column !== undefined && isPendingWord(cells[column]?.text ?? ''),
		) ||
		(layout.pendingSuffix !== undefined &&
			(cells[layout.pendingSuffix.column]?.text ?? '').endsWith(layout.pendingSuffix.text)) ||
		layout.description.some((column) =>
			PENDING_SUFFIXES.some((suffix) => (cells[column]?.text ?? '').trim().toLowerCase().endsWith(suffix)),
		);
	// A pending row is a row of the table all the same: one of another width is not skipped but refused.
	const width = rowWidthOf(groups.map(([row]) => row));
	const entries = groups.filter((lines) => !lines.some(pending) || !fitsRow(lines[0], layout, width));
	// No built-in layout writes balance lines, and a Wisp export's text may be the owner's own words.
	const named = options.owned ? entries.filter(([row]) => namedBalance(row, layout)) : [];
	const body = entries.filter((lines) => !named.includes(lines));
	const balances = balancesAround(groups, named, layout);
	if (!balances) return null;
	const statements = readRows(body, balances, records.slice(0, layout.skipBefore ?? 0), layout, width);
	if (!statements || statements === 'severalAccounts') return statements;
	if (options.owned && !plausible(statements, options.today ?? new Date().toISOString().slice(0, 10))) return null;
	if (statements.length > 0) statements[0].entriesSkipped = groups.length - entries.length;
	return {
		layout,
		statements,
		dateCheck: options.owned
			? dateCheck(
					body.map(([row]) => row),
					layout,
				)
			: null,
	};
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

/** BancoPosta leaves the value date of its balance lines empty. */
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

/**
 * A payment can be named like a balance (a transfer of a `closing balance`), so the lines so named are balances only
 * as a pair around the whole table that adds up with its rows (`readRows`).
 */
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
		// Balances signed unlike the rows could add up with the wrong sign.
		if (debitsNegative && !writesDebitsNegative(stated, layout)) throw new RowProblem();
		const read = (lines: readonly TableCell[][]) => readRow(lines, layout, lineIban, debitsNegative, width);
		rows = body.map(read);
		if (stated.length > 0) {
			const [opening, closing] = stated.map((line) => read([line]));
			const total = rows.reduce((sum, {units}) => sum + units, opening.units);
			if (total !== closing.units || new Set([opening, closing, ...rows].map(accountKey)).size > 1) {
				throw new RowProblem();
			}
		}
		// Rows that read but name more than one account would mix those accounts in one statement; a row naming none,
		// such as a card statement's payment, names no other.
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
		// A file that names no account is told apart by its bank, as the owner named it.
		bank: group[0].iban || group[0].otherId ? null : layout.bank,
		servicerBic: null,
		accountCurrency: group[0].currency,
		sequenceNumber: null,
		entriesSkipped: 0,
		openingBalance: null,
		closingBalance: null,
		// In booking order: a file listing the newest first is turned around.
		rows: (order === 'reversed' ? [...group].reverse() : group).map(
			({iban: _iban, otherId: _otherId, units: _units, balance: _balance, ...row}) => row,
		),
	}));
}

function accountKey({iban, otherId, currency}: ReadRow): string {
	return JSON.stringify([iban, otherId, currency]);
}

/** The public BancoPosta sample has a stray `|` in the cells of its balance lines. */
function unpiped(line: readonly TableCell[]): TableCell[] {
	return line.map((cell) => ({...cell, text: cell.text.replaceAll('|', '')}));
}

function ibanOnLine(line: readonly TableCell[] | undefined): string {
	const text = (line ?? [])
		.map(({text}) => text)
		.join(' ')
		.toUpperCase();
	const ibans = new Set(
		[...text.matchAll(IBAN_IN_TEXT)].flatMap(([match]) => {
			const iban = normalizeIban(match);
			return iban ? [iban] : [];
		}),
	);
	if (ibans.size !== 1) throw new RowProblem();
	return [...ibans][0];
}

function balanceOrder(groups: readonly ReadRow[][]): 'file' | 'reversed' | null {
	const follows = (group: readonly ReadRow[]) =>
		group.every((row, index) => index === 0 || row.balance!.units === group[index - 1].balance!.units + row.units);
	if (groups.every(follows)) return 'file';
	if (groups.every((group) => follows([...group].reverse()))) return 'reversed';
	return null;
}

/**
 * Whether the file writes its money out as negative numbers: every non-empty value of its money out column is zero
 * or negative. Decided once per file, before any row is read; false for other amount kinds.
 */
function writesDebitsNegative(records: readonly TableCell[][], layout: CsvLayout): boolean {
	const {amount} = layout;
	if (amount.kind !== 'debitCredit') return false;
	return records.every((row) => {
		const cell = row[amount.debitColumn];
		return !cell || cell.text.trim() === '' || parseAmount(cell, layout, true).units <= 0n;
	});
}

/**
 * Whether a row has the layout's width; a workbook does not store the empty cells at a row's end. A text row may end
 * in more empty cells than the header has (Sparda-Bank, mBank) when every row of the file has that same width
 * (`width`, null when they differ): one row longer than the rest is one shifted by a stray cell. A lone row may only
 * when the header does not end in an empty column.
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
	// A value or transaction date may be left empty on some rows (card payments); the booking date may not.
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
	if (!CURRENCY.test(currency)) throw new RowProblem();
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
	// Exactly one side filled; a zero on the other side counts as empty.
	const read = (cell: TableCell) => (cell.text.trim() === '' ? null : parseAmount(cell, layout, true));
	const debit = read(cells[amount.debitColumn]);
	const credit = read(cells[amount.creditColumn]);
	const filled = [debit, credit].filter((value) => value !== null && value.units !== 0n);
	if (filled.length > 1 || (debit === null && credit === null)) throw new RowProblem();
	// Money in is read by its sign as written, so a negative one (a reversal) is money out. Money out from a file that
	// writes it as negative numbers is money out by its size; otherwise v is -v, so a negative one among positive ones
	// (a reversal) is money in.
	if (debit && debit.units !== 0n) {
		return {units: debitsNegative ? debit.units : -debit.units, scale: debit.scale};
	}
	return credit ?? {units: 0n, scale: debit!.scale};
}

function parseAmount(cell: TableCell, layout: CsvLayout, signed: boolean): Decimal {
	// A leading apostrophe is how a spreadsheet marks a number kept as text (Crédit Agricole Italia).
	const text = cell.text.trim().replace(/^'/, '');
	if (cell.number) {
		const number = Number(text);
		if (!Number.isFinite(number) || Math.abs(number) >= 1e15 || (!signed && number < 0)) throw new RowProblem();
		// Spreadsheet numbers are binary floats; eight decimals undo the rounding noise.
		const amount = parseDecimal(number.toFixed(8).replace(/\.?0+$/, ''), '.');
		if (!amount) throw new RowProblem();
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

/** The number without its thousands separators, which must group the whole part in threes. */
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

function hasBookingDate(cells: readonly TableCell[], layout: CsvLayout): boolean {
	const cell = cells[layout.bookingDate];
	return cell !== undefined && dateOf(cell, layout) !== null;
}

function tryParseDate(text: string, format: CsvDateFormat, today = new Date()): string | null {
	const {pattern, order, shortYear} = DATE_PATTERNS[format];
	const parts = pattern.exec(text);
	if (!parts) return null;
	let year = parts[order[0]];
	if (shortYear) {
		// A two-digit year is the latest one that is not more than a year ahead.
		const full = 2000 + Number(year);
		year = String(full > today.getUTCFullYear() + 1 ? full - 100 : full);
	}
	const month = MONTH_NUMBERS[parts[order[1]].toLowerCase()] ?? parts[order[1]];
	const date = `${year}-${month.padStart(2, '0')}-${parts[order[2]].padStart(2, '0')}`;
	return isCalendarDate(date) ? date : null;
}

/**
 * Empty, or an old account number of digits only: none. A BIC and an IBAN in one cell, as Triodos writes them: the
 * IBAN. Anything else must be a valid IBAN.
 */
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
