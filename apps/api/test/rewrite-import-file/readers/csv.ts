import type {RewriteRules} from '../rules';
import {Field, StatementFile, decodeText, valueOf} from '../statement-file';
import {TableCells, tableStatements} from './table';

export function readCsv(bytes: Buffer, {columns}: RewriteRules): StatementFile {
	if (!columns) throw new Error('rewrite.json needs the columns of a CSV file');
	const {delimiter, quote} = columns;
	const {text, encode} = decodeText(bytes);
	const unescape = (written: string) => written.replaceAll(quote + quote, quote);
	const cells: TableCells = [[]];
	let index = text.startsWith('\ufeff') ? 1 : 0;
	while (index < text.length) {
		const start = index;
		const quoted = text[index] === quote;
		if (quoted) index = closingQuote(text, index + 1, quote) + 1;
		while (index < text.length && !`${delimiter}\r\n`.includes(text[index])) index++;
		cells.at(-1)!.push(cellField(text, start, index, quote));
		if (text[index] === delimiter) {
			index++;
		} else if (index < text.length) {
			index += text.startsWith('\r\n', index) ? 2 : 1;
			cells.push([]);
		}
	}
	return {
		text,
		encode,
		fixedWidth: false,
		decimal: columns.decimal,
		unescape,
		escape: (value) => value.replaceAll(quote, quote + quote),
		fields: cells.flat().filter((cell) => cell !== undefined),
		statements: tableStatements(cells, columns, (cell) => valueOf({text, unescape}, cell)),
	};
}

function closingQuote(text: string, from: number, quote: string): number {
	let close = text.indexOf(quote, from);
	while (close >= 0 && text[close + 1] === quote) close = text.indexOf(quote, close + 2);
	if (close < 0) throw new Error('A quoted cell never ends');
	return close;
}

function cellField(text: string, from: number, to: number, quote: string): Field | undefined {
	const quoted = text[from] === quote;
	const start = quoted ? from + 1 : from;
	const end = to > start && text[to - 1] === quote ? to - 1 : to;
	const suffix = quoted ? '' : text.slice(end, to);
	return text.slice(start, end).trim() ? {pieces: [{start, end}], role: 'text', suffix} : undefined;
}
