import {readCsv} from './csv';
import {ParseRefusal} from './parse-result';

const COMMA = {delimiter: ',', quote: '"'};

describe('readCsv', () => {
	it('reads quoted fields holding the delimiter, line breaks and doubled quotes', () => {
		const text = 'Date,Description\r\n2026-03-02,"Example Shop, ""Centre""\nreceipt 1"\r\n';

		expect(readCsv(text, COMMA)).toEqual([
			['Date', 'Description'],
			['2026-03-02', 'Example Shop, "Centre"\nreceipt 1'],
		]);
	});

	it('ends a record at CRLF, LF or CR, skips blank lines and keeps a last record without a line break', () => {
		expect(readCsv('a;b\r\n\r\nc;d\n\ne;f\rg;h', {delimiter: ';', quote: '"'})).toEqual([
			['a', 'b'],
			['c', 'd'],
			['e', 'f'],
			['g', 'h'],
		]);
	});

	it('keeps empty fields, including a line of only delimiters', () => {
		expect(readCsv('a,,c\n,,\n', COMMA)).toEqual([
			['a', '', 'c'],
			['', '', ''],
		]);
	});

	it('reads a quote inside an unquoted field as text', () => {
		expect(readCsv('12" screen,40\n', COMMA)).toEqual([['12" screen', '40']]);
	});

	it('uses the given quote character only', () => {
		expect(readCsv('\'a,b\',"c"\n', {delimiter: ',', quote: "'"})).toEqual([['a,b', '"c"']]);
	});

	it('stops after the limit, without reading an unclosed field after it', () => {
		expect(readCsv('a,b\nc,d\n"open', COMMA, 2)).toEqual([
			['a', 'b'],
			['c', 'd'],
		]);
	});

	it('refuses a quoted field left open at the end of the text', () => {
		expect(() => readCsv('a,"open\n', COMMA)).toThrow(new ParseRefusal('parse_failed'));
	});
});
