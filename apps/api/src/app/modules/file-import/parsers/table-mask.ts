import {MAX_LAYOUT_COLUMNS, PENDING_WORDS} from './csv-layout';
import {ISO_CURRENCY_CODES} from './currency-codes';

export type FoundTableParts = {
	header: readonly string[] | null;
	headerAsWritten: boolean;
	linesAbove: readonly {line: number; cells: readonly string[]}[];
	rows: readonly (readonly string[])[];
	linesBelow: readonly (readonly string[])[];
	columnCount: number;
};

export type MaskedTable = {
	header: string[] | null;
	linesAbove: {line: number; cells: string[]}[];
	rows: string[][];
	linesBelow: string[][];
	columnShapes: string[];
	columns: ColumnHint[];
};

export type ColumnHint = {
	shapes: string[];
	sameValue: boolean;
};

export const MAX_MASKED_CELL_LENGTH = 60;
export const MAX_HEADER_CELL_LENGTH = 80;
const MAX_HEADER_CELLS = 200;
const MAX_LINES_ABOVE = 10;
const MAX_LINES_BELOW = 3;
export const MAX_COLUMN_SHAPES = 6;
const MIN_SAME_VALUE_ROWS = 3;

export function maskTable(table: FoundTableParts): MaskedTable {
	const {rows, columnCount} = table;
	const cellOf = (row: readonly string[], column: number) => (row[column] ?? '').trim();
	const maskLine = (line: readonly string[]) =>
		line.slice(0, MAX_LAYOUT_COLUMNS).map((value) => maskCell(value.trim()));
	const sampled = [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])]
		.filter((index) => index >= 0 && index < rows.length)
		.map((index) => rows[index]);
	return {
		header:
			table.header &&
			table.header
				.slice(0, MAX_HEADER_CELLS)
				.map((value) =>
					/\p{N}/u.test(value) || !table.headerAsWritten
						? maskText(value)
						: [...value].slice(0, MAX_HEADER_CELL_LENGTH).join(''),
				),
		linesAbove: table.linesAbove.slice(-MAX_LINES_ABOVE).map(({line, cells}) => ({line, cells: maskLine(cells)})),
		rows: sampled.map((row) =>
			row.slice(0, columnCount).map((_, column) => {
				const value = cellOf(row, column);
				return isPlainWord(value) ? value : maskCell(value);
			}),
		),
		linesBelow: table.linesBelow.slice(0, MAX_LINES_BELOW).map(maskLine),
		columnShapes: Array.from({length: columnCount}, (_, column) => maskText(cellOf(rows[0] ?? [], column))),
		columns: Array.from({length: columnCount}, (_, column) => columnHint(rows.map((row) => cellOf(row, column)))),
	};
}

function columnHint(values: readonly string[]): ColumnHint {
	// A Map keeps insertion order.
	const counts = new Map<string, number>();
	for (const value of values) {
		const shape = maskText(value);
		counts.set(shape, (counts.get(shape) ?? 0) + 1);
	}
	const shapes = [...counts.keys()]
		.sort((left, right) => counts.get(right)! - counts.get(left)!)
		.slice(0, MAX_COLUMN_SHAPES);
	if (counts.has('') && !shapes.includes('')) shapes[shapes.length - 1] = '';
	const filled = new Set(values.filter((value) => value !== ''));
	return {shapes, sameValue: values.length >= MIN_SAME_VALUE_ROWS && filled.size === 1};
}

function maskCell(value: string): string {
	return ISO_CURRENCY_CODES.has(value) ? value : maskText(value);
}

/**
 * Every numeric character becomes `9` (not only decimal digits: ², ½, Ⅻ) and every letter `a` or `A`; the combining
 * marks after a masked character are dropped, so an accent written as a mark masks like one written in its letter.
 */
function maskText(text: string): string {
	let masked = false;
	return [...text]
		.slice(0, MAX_MASKED_CELL_LENGTH)
		.map((character) => {
			if (/\p{M}/u.test(character) && masked) return '';
			masked = /[\p{N}\p{L}]/u.test(character);
			if (/\p{N}/u.test(character)) return '9';
			if (!masked) return character;
			return character === character.toLowerCase() && character !== character.toUpperCase() ? 'a' : 'A';
		})
		.join('');
}

export const PLAIN_WORDS: ReadonlySet<string> = new Set([
	...['+', '-', 'd', 'c', 'dr', 'cr', 'db', 'dbit', 'crdt', 'debit', 'credit', 'in', 'out'],
	...['af', 'bij', 'debet', 'uit', 's', 'h', 'soll', 'haben', 'eingang', 'ausgang', 'débit', 'crédit'],
	...['dare', 'avere', 'addebito', 'accredito', 'cargo', 'abono', 'wn', 'ma', 'uznanie', 'obciążenie'],
	...['booked', 'gebucht', 'geboekt', 'contabilizzato'],
	...PENDING_WORDS,
]);

export function isPlainWord(value: string): boolean {
	return PLAIN_WORDS.has(value.trim().toLowerCase());
}
