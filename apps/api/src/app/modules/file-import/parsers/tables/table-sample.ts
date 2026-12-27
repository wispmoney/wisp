import type {BankImportDateReadings} from '@wisp/contracts';

import {endsWithLineBreak, readCsv} from '../containers/csv';
import {readWorkbook} from '../containers/workbook';
import {type WorkbookSheet} from '../containers/workbook-sheet';
import {isZip} from '../containers/zip-reader';
import {MAX_LAYOUT_COLUMNS} from '../parse-limits';
import {startsLikeDate} from '../values/dates';
import {DATE_WORDS, DATE_WORD_ENDINGS} from './bank-words';
import {
	CSV_DELIMITERS,
	CsvDelimiter,
	CsvTextEncoding,
	decodeTable,
	detectEncoding,
	isPendingWord,
	mayBePending,
	titlesPendingTable,
} from './csv-layout';
import {type TableCell, dateReadings, textCell, toCells, workbookCells} from './table-cell';
import {MaskedTable, maskTable} from './table-mask';

export type TableShape =
	{source: 'text'; delimiter: CsvDelimiter; quote: '"' | "'"; encoding: CsvTextEncoding} | {source: 'xlsx'};

export type TableExample = {text: string; readAs: BankImportDateReadings; isDayCount: boolean};

export type TableSample = {
	shape: TableShape;
	columnCount: number;
	skipBefore: number;
	rowsAbove: number;
	skipAfter: number;
	rowsBelow: number;
	endsWithLineBreak: boolean | null;
	endsInCutRow: boolean;
	header: string[] | null;
	continuationColumn: number | null;
	textSpills: boolean;
	rowCount: number;
	examples: (TableExample | null)[];
	masked: MaskedTable;
};

export const MAX_EXAMPLE_LENGTH = 60;

const BINARY = /[\u0000-\u0008\u000e-\u001f]/;
const DIGIT = /\p{Nd}/u;
const LETTER = /\p{L}/u;

export function sampleTable(bytes: Uint8Array): TableSample | null {
	const table = findTable(bytes);
	const measured = table && measureTable(table);
	if (!measured) return null;
	const {examples, mask, ...sample} = measured;
	return {...sample, examples: examples(), masked: mask()};
}

export function holdsTable(bytes: Uint8Array, sheet: WorkbookSheet | null): boolean {
	const table = sheet ? workbookTable(sheet) : findTable(bytes);
	return table !== null && measureTable(table) !== null;
}

type MeasuredTable = Omit<TableSample, 'examples' | 'masked'> & {
	examples: () => TableSample['examples'];
	mask: () => MaskedTable;
};

function measureTable(table: FoundTable): MeasuredTable | null {
	const {shape, records} = table;
	const text = shape.source === 'text';
	const columnCount = Math.max(...records.slice(table.start, table.end).map((row) => row.length));
	if (columnCount < 2 || columnCount > MAX_LAYOUT_COLUMNS) return null;
	const padded = (row: readonly string[]) => text && paddedLine(row, columnCount);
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
	const hasHeader =
		headerLine >= 0 &&
		looksLikeHeader(above) &&
		!padded(above) &&
		(firstRow > 0 || (text && above.length < columnCount && above.length >= Math.max(...rows.map(filledWidth))));
	const start = hasHeader ? headerLine : table.start + firstRow;
	const outside = rowsOfTable(rows, columnCount, workbookHeader);
	const mayCarryOn =
		end < table.end && onlyFilledColumn(records[end]) !== null && outside.fitsDateColumns(records[end]);
	if (records.slice(end).some((row) => row.length === columnCount && outside.below(row))) return null;
	const tableLines = text ? [rows] : [rows, records.slice(headerLine + 1, table.end)];
	const header = hasHeader ? records[headerLine].map((value) => value.replace(/\ufeff/g, '').trim()) : null;
	return {
		shape,
		columnCount,
		skipBefore: start,
		rowsAbove: records.slice(0, start).filter(hasHeader ? outside.above : outside.below).length,
		skipAfter: records.length - end,
		rowsBelow: records.slice(end).filter(outside.below).length + (mayCarryOn ? 1 : 0),
		endsWithLineBreak: table.endsWithLineBreak,
		endsInCutRow: table.endsWithLineBreak === false && end < records.length && outside.cutRow(records.at(-1)!),
		header,
		continuationColumn,
		textSpills: table.textSpills,
		rowCount: rows.length,
		examples: () => {
			const cells = table
				.cells()
				.slice(table.start + firstRow, end)
				.filter((row) => !continues(row.map(({text}) => text)));
			return Array.from({length: columnCount}, (_, column) => exampleOf(cells, column, header?.[column] ?? ''));
		},
		mask: () =>
			maskTable({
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

function exampleOf(rows: readonly (readonly TableCell[])[], column: number, heading: string): TableExample | null {
	const filled = rows.filter((row) => (row[column] ?? textCell('')).text.trim() !== '');
	const counts = filled.find((row) => !mayBePending(row.map(({text}) => text))) ?? filled.at(0);
	if (!counts) return null;
	const cell = counts[column];
	const characters = [...cell.text.trim().replace(/\s+/g, ' ')];
	return {
		text:
			characters.length <= MAX_EXAMPLE_LENGTH
				? characters.join('')
				: `${characters.slice(0, MAX_EXAMPLE_LENGTH - 1).join('')}…`,
		readAs: dateReadings(cell),
		isDayCount: cell.number && SERIAL_DATE.test(String(Number(cell.text))) && namesDate(heading),
	};
}

function headerNamesDate(
	header: readonly string[],
	rows: readonly (readonly string[])[],
	columnCount: number,
	workbook: boolean,
): boolean {
	return Array.from({length: columnCount}, (_, column) => column).some((column) => {
		const filled = rows.map((row) => (row[column] ?? '').trim()).filter((cell) => cell !== '');
		const dates = filled.filter((cell) => DATE_SHAPE.test(cell) || (workbook && SERIAL_DATE.test(cell))).length;
		// comdirect: a payment not booked yet is dated "offen".
		return dates > 0 && dates * 2 >= filled.length && namesDate(header[column] ?? '');
	});
}

const SERIAL_DATE = /^[2-7]\d{4}(?:\.\d+)?$/;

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

export function onlyFilledColumn(cells: readonly string[]): number | null {
	const column = cells.findIndex((cell) => cell.trim() !== '');
	return column !== -1 && cells.slice(column + 1).every((cell) => cell.trim() === '') ? column : null;
}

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

function paddedLine(cells: readonly string[], columnCount: number): boolean {
	return cells.length >= columnCount && filledWidth(cells) * 2 <= columnCount && !looksLikeRow(cells);
}

export function rowsOfTable(
	rows: readonly (readonly string[])[],
	columnCount: number,
	workbookHeader: readonly string[] | null,
): {
	above: (cells: readonly string[]) => boolean;
	below: (cells: readonly string[]) => boolean;
	fitsDateColumns: (cells: readonly string[]) => boolean;
	cutRow: (cells: readonly string[]) => boolean;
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
	// XLSX: a workbook row ends at its last filled cell.
	const cutShort = (cells: readonly string[]) =>
		dateColumns.some(
			(column) =>
				isDate((cells[column] ?? '').trim(), column) &&
				(cells.length < columnCount || dayCountColumns.includes(column)),
		);
	const below = (cells: readonly string[]) =>
		(looksLikeRow(cells) || cutShort(cells)) && !paddedLine(cells, columnCount) && fitsDateColumns(cells);
	const cutRow = (cells: readonly string[]) =>
		hasDateInDateColumn(cells) ||
		dateColumns.some((column) => endsInDate(cells, column, rows.map((row) => row[column] ?? '').join('')));
	return {above: (cells) => cells.length >= columnCount && below(cells), below, fitsDateColumns, cutRow};
}

export function endsInDate(cells: readonly string[], dateColumn: number, dateCharacters: string): boolean {
	return dateColumn === cells.length - 1 && startsLikeDate(cells[dateColumn].trim(), dateCharacters);
}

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

type FoundTable = {
	shape: TableShape;
	records: string[][];
	cells: () => TableCell[][];
	start: number;
	end: number;
	textSpills: boolean;
	endsWithLineBreak: boolean | null;
};

function findTable(bytes: Uint8Array): FoundTable | null {
	const sheet = readWorkbook(bytes);
	if (sheet) return workbookTable(sheet);
	return isZip(bytes) ? null : textTable(bytes);
}

function textTable(bytes: Uint8Array): FoundTable | null {
	const encoding = detectEncoding(bytes);
	const text = decodeTable(bytes, encoding);
	if (text === null || BINARY.test(text)) return null;
	let best: (Omit<FoundTable, 'cells'> & {length: number; columns: number}) | null = null;
	for (const quote of ['"', "'"] as const) {
		for (const delimiter of CSV_DELIMITERS) {
			let lines: string[][];
			try {
				lines = withoutEmptyLines(readCsv(text, {delimiter, quote}));
			} catch {
				continue;
			}
			if (splitsQuotedCells(lines, delimiter, quote) || joinsQuotedCells(lines, delimiter, quote)) continue;
			let {records} = withoutPendingTable(lines);
			const pendingLines = lines.length - records.length;
			const spilled = delimiter === ',' ? null : withSpilledText(records);
			if (spilled) records = spilled;
			const run = longestRun(records);
			if (!run) continue;
			const columns = records[run.start].length;
			const length = run.end - run.start + pendingLines;
			if (!best || length > best.length || (length === best.length && columns > best.columns)) {
				best = {
					shape: {source: 'text', delimiter, quote, encoding},
					records,
					...run,
					length,
					columns,
					textSpills: spilled !== null,
					endsWithLineBreak: endsWithLineBreak(text),
				};
			}
		}
	}
	if (!best) return null;
	const {records} = best;
	return {
		shape: best.shape,
		records,
		cells: () => toCells(records),
		start: best.start,
		end: best.end,
		textSpills: best.textSpills,
		endsWithLineBreak: best.endsWithLineBreak,
	};
}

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
	return joined.every(looksLikeRow) ? [...records.slice(0, headerLine + 1), ...joined] : null;
}

export function joinSpilled(cells: readonly string[]): string {
	return cells
		.map((cell) => cell.trim())
		.filter(Boolean)
		.join(' ');
}

type Cell = string | {text: string};

const textOf = (cell: Cell) => (typeof cell === 'string' ? cell : cell.text);

export function withoutEmptyLines<T extends Cell>(records: T[][]): T[][] {
	return records.filter((cells) => cells.some((cell) => textOf(cell).trim() !== ''));
}

// apps/api/docs/file-import-tables.md, "Rows left out": a table the bank titles as pending, under the header of the
// table above it and at the end of the file, is left out.
export function withoutPendingTable<T extends Cell>(records: T[][]): {records: T[][]; pendingRows: number} {
	const lineAt = (index: number) => (records[index] ?? []).map(textOf);
	const title = records.findIndex((cells, index) => {
		const line = cells.map(textOf);
		const column = onlyFilledColumn(line);
		return column !== null && titlesPendingTable(line[column]) && repeatsHeader(records, index + 1);
	});
	if (title === -1) return {records, pendingRows: 0};
	const firstRow = title + 2;
	let end = firstRow;
	while (looksLikeRow(lineAt(end))) end++;
	const pendingRows = end - firstRow;
	if (looksLikeTotal(lineAt(end))) end++;
	return end === records.length ? {records: records.slice(0, title), pendingRows} : {records, pendingRows: 0};
}

function repeatsHeader(records: readonly (readonly Cell[])[], index: number): boolean {
	const folded = (cells: readonly Cell[]) =>
		cells
			.slice(0, filledWidth(cells.map(textOf)))
			.map((cell) => textOf(cell).trim().toLowerCase())
			.join('\n');
	const line = (records[index] ?? []).map(textOf);
	if (!looksLikeHeader(line) || onlyFilledColumn(line) !== null) return false;
	const header = folded(line);
	return records.slice(0, index).some((cells) => folded(cells) === header);
}

function looksLikeTotal(cells: readonly string[]): boolean {
	const [, ...afterLabel] = cells.filter((cell) => cell.trim() !== '');
	return afterLabel.some(looksLikeValue);
}

function joinsQuotedCells(records: readonly string[][], delimiter: string, quote: '"' | "'"): boolean {
	const joints = CSV_DELIMITERS.filter((other) => other !== delimiter).map((other) => `${quote}${other}${quote}`);
	return records.some((cells) => cells.some((cell) => joints.some((joint) => cell.includes(joint))));
}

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

function workbookTable(sheet: WorkbookSheet): FoundTable | null {
	const {records: cells} = withoutPendingTable(workbookCells(sheet));
	const records = cells.map((row) => row.map(({text}) => text));
	const width = Math.max(0, ...records.map((row) => row.length));
	if (width < 2) return null;
	const start = records.findIndex((row) => row.length === width);
	let end = start + 1;
	while (end < records.length && records[end].length >= 2) end++;
	if (end - start < 2) return null;
	return {
		shape: {source: 'xlsx'},
		records,
		cells: () => cells,
		start,
		end,
		textSpills: false,
		endsWithLineBreak: null,
	};
}
