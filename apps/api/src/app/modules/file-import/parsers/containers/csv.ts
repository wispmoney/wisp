import {ParseRefusal} from '../parse-result';

export type CsvDialect = {delimiter: string; quote: string};

/**
 * CSV: RFC 4180 records: a quote opens a quoted field only at the start of a field, and a doubled quote inside one is a
 * quote; CRLF, LF or CR ends a record.
 */
export function readCsv(text: string, {delimiter, quote}: CsvDialect, limit = Number.POSITIVE_INFINITY): string[][] {
	const records: string[][] = [];
	let record: string[] = [];
	let field = '';
	let quoted = false;
	let index = 0;
	while (index < text.length && records.length < limit) {
		if (quoted) {
			const close = text.indexOf(quote, index);
			const end = close === -1 ? text.length : close;
			field += text.slice(index, end);
			if (close === -1) index = end;
			else if (text[close + 1] === quote) {
				field += quote;
				index = close + 2;
			} else {
				quoted = false;
				index = close + 1;
			}
			continue;
		}
		const character = text[index];
		if (character === quote && field === '') {
			quoted = true;
			index++;
		} else if (character === delimiter) {
			record.push(field);
			field = '';
			index++;
		} else if (character === '\n' || character === '\r') {
			index += character === '\r' && text[index + 1] === '\n' ? 2 : 1;
			record.push(field);
			if (record.length > 1 || record[0] !== '') records.push(record);
			record = [];
			field = '';
		} else {
			const end = unquotedEnd(text, index, delimiter);
			field += text.slice(index, end);
			index = end;
		}
	}
	if (records.length >= limit) return records;
	if (quoted) throw new ParseRefusal('parse_failed');
	record.push(field);
	if (record.length > 1 || record[0] !== '') records.push(record);
	return records;
}

export function endsWithLineBreak(text: string): boolean {
	return /[\r\n]$/.test(text);
}

function unquotedEnd(text: string, start: number, delimiter: string): number {
	let end = start + 1;
	while (end < text.length) {
		const character = text[end];
		if (character === delimiter || character === '\n' || character === '\r') break;
		end++;
	}
	return end;
}

export function closesQuotes(text: string, {delimiter, quote}: CsvDialect): boolean {
	let fieldStart = true;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (character === quote && fieldStart) {
			let close = text.indexOf(quote, index + 1);
			while (close !== -1 && text[close + 1] === quote) close = text.indexOf(quote, close + 2);
			if (close === -1) return false;
			fieldStart = false;
			index = close;
		} else {
			fieldStart = character === delimiter || character === '\n' || character === '\r';
		}
	}
	return true;
}
