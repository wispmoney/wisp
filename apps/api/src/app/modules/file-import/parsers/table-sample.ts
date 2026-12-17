import {readCsv} from './csv';
import {
	CSV_DELIMITERS,
	CsvDelimiter,
	CsvTextEncoding,
	MAX_LAYOUT_COLUMNS,
	decodeTable,
	detectEncoding,
	isPendingWord,
} from './csv-layout';
import {MaskedTable, maskTable} from './table-mask';
import {type XlsxSheet, isXlsx, readFirstSheet} from './xlsx';
import {isZip} from './zip-reader';

export type TableShape =
	{source: 'text'; delimiter: CsvDelimiter; quote: '"' | "'"; encoding: CsvTextEncoding} | {source: 'xlsx'};

export type TableSample = {
	shape: TableShape;
	columnCount: number;
	skipBefore: number;
	/**
	 * Lines above the table that look like rows (`looksLikeRow`). A layout skipping them would drop them, so such a
	 * table is not mapped.
	 */
	rowsAbove: number;
	skipAfter: number;
	/** Lines below the table that look like rows or the rest of one, such as a last row cut short; not mapped either. */
	rowsBelow: number;
	header: string[] | null;
	/**
	 * The column whose text goes on in the lines below a row, which fill nothing else; null when no line between two
	 * rows does. Those lines are neither counted nor masked as rows.
	 */
	continuationColumn: number | null;
	/** Rows run past the header, the last column's text going on in the cells there; those are joined onto it. */
	textSpills: boolean;
	rowCount: number;
	masked: MaskedTable;
};

/** Text characters that never appear in a statement: a file holding them is not a text table. */
const BINARY = /[\u0000-\u0008\u000e-\u001f]/;
const DIGIT = /\p{Nd}/u;
const LETTER = /\p{L}/u;

/**
 * Null for a table that rows of its width follow below a line of another width: skipping the lines below it would drop
 * them. A file whose first line looks like a row has no header.
 */
export function sampleTable(bytes: Uint8Array): TableSample | null {
	const table = findTable(bytes);
	if (!table) return null;
	const {shape, records} = table;
	const text = shape.source === 'text';
	const columnCount = Math.max(...records.slice(table.start, table.end).map((row) => row.length));
	if (columnCount < 2 || columnCount > MAX_LAYOUT_COLUMNS) return null;
	const padded = (row: readonly string[]) => text && paddedLine(row, columnCount);
	// Rows start below the run's last header that is not padding, as titles, account lines and balances may sit above it
	// in lines of the table's width; a line above it that could be a row is counted, not dropped (`rowsAbove`). A line
	// of one cell names no columns.
	const run = records.slice(table.start, table.end);
	const lastHeader = run.findLastIndex(
		(row) => looksLikeHeader(row) && onlyFilledColumn(row) === null && !padded(row),
	);
	const firstRow = run.findIndex((row, index) => index > lastHeader && row.some(looksLikeValue) && !padded(row));
	if (firstRow === -1) return null;
	const headerLine = table.start + firstRow - 1;
	const above = records[headerLine];
	const workbookHeader = !text && firstRow > 0 && looksLikeHeader(above) ? above : null;
	let end = table.end;
	// The last line is below the table when it is padding, or holds a word where the lines above it all hold a date
	// (`Kontostand`).
	while (
		end - 1 > table.start + firstRow &&
		(padded(records[end - 1]) ||
			!rowsOfTable(records.slice(table.start + firstRow, end - 1), columnCount, workbookHeader).fitsDateColumns(
				records[end - 1],
			))
	) {
		end--;
	}
	const continuationColumn = continuationColumnOf(records.slice(table.start + firstRow, end));
	const continues = (row: readonly string[]) =>
		continuationColumn !== null && onlyFilledColumn(row) === continuationColumn;
	while (end < table.end && continues(records[end])) end++;
	const rows = records.slice(table.start + firstRow, end).filter((row) => !continues(row));
	// A padded line (a title, a holder's name) is never the header: a header's cells are sent as written.
	const hasHeader =
		headerLine >= 0 &&
		looksLikeHeader(above) &&
		!padded(above) &&
		(firstRow > 0 || (text && above.length < columnCount && above.length >= Math.max(...rows.map(filledWidth))));
	const start = hasHeader ? headerLine : table.start + firstRow;
	const outside = rowsOfTable(rows, columnCount, workbookHeader);
	// Without a line between two rows to show it, a lone text below the last row may be its rest or a closing line.
	const mayCarryOn =
		end < table.end && onlyFilledColumn(records[end]) !== null && outside.fitsDateColumns(records[end]);
	if (records.slice(end).some((row) => row.length === columnCount && outside.below(row))) return null;
	// A workbook's total line may hold dates or words of its own, so it can only keep a header masked.
	const tableLines = text ? [rows] : [rows, records.slice(headerLine + 1, table.end)];
	const header = hasHeader ? records[headerLine].map((value) => value.replace(/\ufeff/g, '').trim()) : null;
	return {
		shape,
		columnCount,
		skipBefore: start,
		// A narrower line above a header is another table's; with no header between, it is a row cut short.
		rowsAbove: records.slice(0, start).filter(hasHeader ? outside.above : outside.below).length,
		skipAfter: records.length - end,
		rowsBelow: records.slice(end).filter(outside.below).length + (mayCarryOn ? 1 : 0),
		header,
		continuationColumn,
		textSpills: table.textSpills,
		rowCount: rows.length,
		masked: maskTable({
			header,
			headerAsWritten:
				header !== null && tableLines.every((lines) => headerNamesDate(header, lines, columnCount, !text)),
			linesAbove: records.slice(0, start).map((cells, line) => ({line, cells})),
			rows,
			linesBelow: records.slice(end),
			columnCount,
		}),
	};
}

/**
 * Whether the header names a date over a column at least half its rows fill with a date, as a bank's header does
 * (`Datum`, `Booking date`, `Buchungstag`). A filled line of the holder's details right above a headerless table
 * (`Name;Jane Roe;City;Springfield`) is taken for the header too; it names no date, so it is masked.
 */
function headerNamesDate(
	header: readonly string[],
	rows: readonly (readonly string[])[],
	columnCount: number,
	workbook: boolean,
): boolean {
	return Array.from({length: columnCount}, (_, column) => column).some((column) => {
		const filled = rows.map((row) => (row[column] ?? '').trim()).filter((cell) => cell !== '');
		const dates = filled.filter((cell) => DATE_SHAPE.test(cell) || (workbook && SERIAL_DATE.test(cell))).length;
		// Pending rows may say `offen` or `Ej bokfört` where the others have a date.
		return dates > 0 && dates * 2 >= filled.length && namesDate(header[column] ?? '');
	});
}

/** A workbook date stored as a day count (`46083`), between 1954 and 2119. */
const SERIAL_DATE = /^[2-7]\d{4}(?:\.\d+)?$/;

/** Words a header writes for a date, in the languages of Europe's bank exports. */
const DATE_WORDS: ReadonlySet<string> = new Set([
	...['date', 'datum', 'data', 'dato', 'datums', 'fecha', 'dátum', 'dátuma'],
	...['created', 'posted', 'completed', 'booking', 'buchung', 'boeking', 'wertstellung', 'valuta', 'valor', 'valeur'],
	...['operaz', 'operazione', 'registrazione', 'contabile', 'bokfört', 'bokført', 'kuupäev', 'päivämäärä', 'tarih'],
]);
/** Ends of compound words that name a date (`Buchungstag`, `Reskontradatum`, `Bokföringsdag`). */
const DATE_WORD_ENDINGS = ['datum', 'dato', 'date', 'stag', 'sdag', 'päivä'];

function namesDate(cell: string): boolean {
	return cell
		.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.some(
			(word) =>
				DATE_WORDS.has(word) ||
				DATE_WORD_ENDINGS.some((ending) => word.length > ending.length && word.endsWith(ending)),
		);
}

/** The one column a line fills; null when it fills none or several. */
export function onlyFilledColumn(cells: readonly string[]): number | null {
	const column = cells.findIndex((cell) => cell.trim() !== '');
	return column !== -1 && cells.slice(column + 1).every((cell) => cell.trim() === '') ? column : null;
}

/**
 * The column whose text goes on in the lines below a row: every line between two rows that fills one column fills
 * this one, and so does the row above it. Such lines only below the last row could as well be a closing line, so
 * they show nothing.
 */
function continuationColumnOf(rows: readonly (readonly string[])[]): number | null {
	const onlyColumns = rows.map(onlyFilledColumn);
	const between = onlyColumns.slice(0, onlyColumns.lastIndexOf(null));
	const column = between.find((only) => only !== null) ?? null;
	if (column === null || between[0] !== null) return null;
	const continued = between.every(
		(only, index) => only === null || (only === column && (rows[index - 1][column] ?? '').trim() !== ''),
	);
	return continued ? column : null;
}

function filledWidth(cells: readonly string[]): number {
	let width = cells.length;
	while (width > 0 && cells[width - 1].trim() === '') width--;
	return width;
}

/**
 * A line written out to the table's width that holds cells in less than half of it and does not look like a row, as
 * banks that pad every line with delimiters write their titles and balances (Postbank, Intesa Sanpaolo). A sparse
 * row (a date, an amount and a name, the rest empty) is no padding.
 */
function paddedLine(cells: readonly string[], columnCount: number): boolean {
	return cells.length >= columnCount && filledWidth(cells) * 2 <= columnCount && !looksLikeRow(cells);
}

/**
 * Which lines outside a table could be among its rows, a layout skipping them would drop: lines that look like rows
 * (`looksLikeRow`), less padded lines and lines whose cell in a date column (one every row above fills with a date
 * only) is a word of two letters or more, such as `Kontostand` on a balance line. A placeholder such as `--` is no
 * word, and a pending word (`offen`) is a row's. Above a header, a line narrower than the table (a summary line of
 * another table) is no row either (`above`); elsewhere one is (`below`, a row cut short). A workbook may store its
 * dates as day counts, which any number can look like, so there they count only under a `workbookHeader` naming a date.
 */
export function rowsOfTable(
	rows: readonly (readonly string[])[],
	columnCount: number,
	workbookHeader: readonly string[] | null,
): {
	above: (cells: readonly string[]) => boolean;
	below: (cells: readonly string[]) => boolean;
	fitsDateColumns: (cells: readonly string[]) => boolean;
} {
	const isDate = (cell: string, column: number) =>
		DATE_SHAPE.test(cell) || (SERIAL_DATE.test(cell) && namesDate(workbookHeader?.[column] ?? ''));
	const dateColumns = Array.from({length: columnCount}, (_, column) => column).filter((column) => {
		const filled = rows.map((row) => (row[column] ?? '').trim()).filter((cell) => cell !== '');
		const pending = (cell: string) => workbookHeader !== null && isPendingWord(cell);
		return (
			filled.some((cell) => isDate(cell, column)) && filled.every((cell) => isDate(cell, column) || pending(cell))
		);
	});
	// A column of five-digit references can pass for day counts, so a word in one marks no line that holds a date.
	const dayCountColumns = dateColumns.filter((column) =>
		rows.some((row) => SERIAL_DATE.test((row[column] ?? '').trim())),
	);
	const hasDateInDateColumn = (cells: readonly string[]) =>
		dateColumns.some((column) => isDate((cells[column] ?? '').trim(), column));
	const fitsDateColumns = (cells: readonly string[]) =>
		dateColumns.every((column) => {
			const cell = (cells[column] ?? '').trim();
			return (
				!/\p{L}{2}/u.test(cell) ||
				DATE_SHAPE.test(cell) ||
				isPendingWord(cell) ||
				(dayCountColumns.includes(column) && hasDateInDateColumn(cells))
			);
		});
	// A line cut short with a date where the rows have one is a row too, though it holds only one value. A workbook row
	// ends at its last filled cell, so one cut short there can have the table's width.
	const cutShort = (cells: readonly string[]) =>
		dateColumns.some(
			(column) =>
				isDate((cells[column] ?? '').trim(), column) &&
				(cells.length < columnCount || dayCountColumns.includes(column)),
		);
	const below = (cells: readonly string[]) =>
		(looksLikeRow(cells) || cutShort(cells)) && !paddedLine(cells, columnCount) && fitsDateColumns(cells);
	return {above: (cells) => cells.length >= columnCount && below(cells), below, fitsDateColumns};
}

/**
 * A cell written like a date: `2026-10-05`, `5.10.2026`, `2026.10.05.`, `05 Oct 2026`, `20261005` (eight digits only
 * when they make a date, not a reference), a time after it.
 */
const DATE_SHAPE =
	/^(?:\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\.?|\d{1,2}[ -]\p{L}{3,4}\.?[ -]\d{2,4}|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:[ T].*)?$/u;

export function looksLikeRow(cells: readonly string[]): boolean {
	return cells.filter(looksLikeValue).length >= 2;
}

function looksLikeValue(cell: string): boolean {
	return (DIGIT.test(cell) && (cell.match(/\p{L}/gu)?.length ?? 0) <= 3) || DATE_SHAPE.test(cell.trim());
}

function looksLikeHeader(row: readonly string[]): boolean {
	return row.some((cell) => LETTER.test(cell.replace(/\ufeff/g, ''))) && !row.some(looksLikeValue);
}

type FoundTable = {shape: TableShape; records: string[][]; start: number; end: number; textSpills: boolean};

function findTable(bytes: Uint8Array): FoundTable | null {
	if (!isZip(bytes)) return textTable(bytes);
	return isXlsx(bytes) ? workbookTable(bytes) : null;
}

function textTable(bytes: Uint8Array): FoundTable | null {
	const encoding = detectEncoding(bytes);
	const text = decodeTable(bytes, encoding);
	if (text === null || BINARY.test(text)) return null;
	let best: (FoundTable & {length: number; columns: number}) | null = null;
	for (const quote of ['"', "'"] as const) {
		for (const delimiter of CSV_DELIMITERS) {
			let records: string[][];
			try {
				records = withoutEmptyLines(readCsv(text, {delimiter, quote}));
			} catch {
				continue;
			}
			if (splitsQuotedCells(records, delimiter, quote) || joinsQuotedCells(records, delimiter, quote)) continue;
			const spilled = delimiter === ',' ? null : withSpilledText(records);
			if (spilled) records = spilled;
			const run = longestRun(records);
			if (!run) continue;
			const columns = records[run.start].length;
			const length = run.end - run.start;
			if (!best || length > best.length || (length === best.length && columns > best.columns)) {
				best = {
					shape: {source: 'text', delimiter, quote, encoding},
					records,
					...run,
					length,
					columns,
					textSpills: spilled !== null,
				};
			}
		}
	}
	return (
		best && {
			shape: best.shape,
			records: best.records,
			start: best.start,
			end: best.end,
			textSpills: best.textSpills,
		}
	);
}

/**
 * The lines with each row's cells past the header joined onto its last column, when most rows below the header run past
 * it, by differing numbers of cells (livebank writes each line of a payment's text in a cell of its own). Null when
 * they do not: a few wider rows hold a stray delimiter, and cells past the header that every row has are a column it
 * does not name. A line narrower than the header may be a row cut short, so such a file is none either. A comma
 * separated file is never one, as an amount with an unquoted decimal comma makes a row wider too.
 */
function withSpilledText(records: string[][]): string[][] | null {
	const headerLine = records.findLastIndex((row) => looksLikeHeader(row));
	const width = records[headerLine]?.length ?? 0;
	const rows = records.slice(headerLine + 1);
	if (width < 2 || rows.length === 0 || rows.some((row) => row.length < width)) return null;
	const filled = rows.map(filledWidth);
	if (
		new Set(rows.map((row) => row.length)).size === 1 ||
		filled.filter((cells) => cells > width).length * 2 <= rows.length
	)
		return null;
	const joined = rows.map((row) => [...row.slice(0, width - 1), joinSpilled(row.slice(width - 1))]);
	// A line left without values could pass for the header, whose cells are sent as written.
	return joined.every(looksLikeRow) ? [...records.slice(0, headerLine + 1), ...joined] : null;
}

export function joinSpilled(cells: readonly string[]): string {
	return cells
		.map((cell) => cell.trim())
		.filter(Boolean)
		.join(' ');
}

export function withoutEmptyLines<T extends string | {text: string}>(records: T[][]): T[][] {
	return records.filter((cells) => cells.some((cell) => (typeof cell === 'string' ? cell : cell.text).trim() !== ''));
}

/**
 * Another delimiter is the file's: a cell holds a quote, that delimiter and a quote (`x";"y`), as quoted cells read
 * with the wrong delimiter come out.
 */
function joinsQuotedCells(records: readonly string[][], delimiter: string, quote: '"' | "'"): boolean {
	const joints = CSV_DELIMITERS.filter((other) => other !== delimiter).map((other) => `${quote}${other}${quote}`);
	return records.some((cells) => cells.some((cell) => joints.some((joint) => cell.includes(joint))));
}

/**
 * The other quote character is the file's: on a line that holds an even count of it, a cell starts with it and a
 * later cell ends with it, as `"23,40"` read with `'` as the quote does (it splits at the comma and keeps the quotes).
 * Cells that only start with it, such as Dutch `'t Hoekje`, do not count.
 */
function splitsQuotedCells(records: readonly string[][], delimiter: string, quote: '"' | "'"): boolean {
	const other = quote === '"' ? "'" : '"';
	return records.some((cells) => {
		if (cells.join(delimiter).split(other).length % 2 === 0) return false;
		const opened = cells.findIndex((cell) => cell.startsWith(other));
		return (
			opened !== -1 &&
			cells.slice(opened).some((cell, index) => cell.endsWith(other) && (index > 0 || cell.length > 1))
		);
	});
}

/**
 * The longest stretch (earliest on a tie) of at least two lines with the same number of cells, two or more, one of
 * which looks like a row: a stretch of title lines is no table.
 */
function longestRun(records: readonly string[][]): {start: number; end: number} | null {
	let best: {start: number; end: number} | null = null;
	let start = 0;
	for (let index = 1; index <= records.length; index++) {
		if (index < records.length && records[index].length === records[start].length) continue;
		if (
			records[start]?.length >= 2 &&
			index - start >= 2 &&
			(!best || index - start > best.end - best.start) &&
			records.slice(start, index).some(looksLikeRow)
		) {
			best = {start, end: index};
		}
		start = index;
	}
	return best;
}

/**
 * A workbook's first sheet: the table starts at the first of its widest rows and runs while rows hold at least two
 * cells. Its empty cells at a row's end are not stored.
 */
function workbookTable(bytes: Uint8Array): FoundTable | null {
	let sheet: XlsxSheet['rows'];
	try {
		sheet = readFirstSheet(bytes).rows;
	} catch {
		return null;
	}
	const records = sheet.map((row) => {
		const cells = row.map((cell) => cell?.value ?? '');
		while (cells.length > 0 && cells[cells.length - 1].trim() === '') cells.pop();
		return cells;
	});
	const width = Math.max(0, ...records.map((row) => row.length));
	if (width < 2) return null;
	const start = records.findIndex((row) => row.length === width);
	let end = start + 1;
	while (end < records.length && records[end].length >= 2) end++;
	if (end - start < 2) return null;
	return {shape: {source: 'xlsx'}, records, start, end, textSpills: false};
}
