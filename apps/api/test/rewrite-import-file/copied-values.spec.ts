import {createWorkbook, createZip} from '../fixtures/statement-file.fixture';
import {filesWispReads, statementFile} from '../utils/import-files';
import {copiedValues} from './copied-values';

const text = (...lines: string[]) => Buffer.from(lines.join('\n'));

describe('copiedValues', () => {
	it('names what a new workbook shares with its original by place and size, never by value', () => {
		const original = createWorkbook([
			['Cuenta', 'ES91 2100 0418 4502 0005 1332'],
			['Fecha', 'Concepto', 'Importe'],
			[46297, 'Compra Zöllner', -33.36],
			[46298, 'Recibo 7740912', 1250],
			[46299, 'Traspaso', 12345],
		]);
		const file = createWorkbook([
			['Cuenta', 'ES9121000418450200051332'],
			['Fecha', 'Concepto', 'Importe'],
			[46297, 'Compra Example', 33.36],
			[46301, 'Recibo ref', 7740912],
			[46302, 'ZOLLNER', 12345],
			[46303, 'Example', -4.5],
		]);

		expect(copiedValues(original, file)).toEqual({
			values: [
				'row 1, column 2: an account number or reference, 22 digits',
				'row 3, column 3: an amount, 4 digits',
				'row 4, column 3: an account number or reference, 7 digits',
				'row 5, column 3: an account number or reference, 5 digits',
			],
			toRead: [
				'row 1, column 1: a word, 6 letters starting with “c”',
				'row 2, column 1: a word, 5 letters starting with “f”',
				'row 2, column 2: a word, 8 letters starting with “c”',
				'row 2, column 3: a word, 7 letters starting with “i”',
				'row 3, column 1: an account number or reference, 5 digits',
				'row 3, column 2: a word, 6 letters starting with “c”',
				'row 4, column 2: a word, 6 letters starting with “r”',
				'row 5, column 2: a word, 7 letters starting with “z”',
			],
		});
	});

	it.each([
		{name: 'an amount after a comma', original: 'a,33.36,EUR', file: 'b,-33.36,CHF'},
		{name: 'an amount after another number and a comma', original: 'a;33,36', file: '7,33.36,1'},
		{name: 'a grouped amount', original: '1.250,00', file: '1\u00a0250,00'},
		{name: 'a decimal amount written as a whole one', original: '12345,00', file: 'a;12345'},
		{name: 'an IBAN and its account number', original: 'NL91ABNA0417164300', file: 'x 0417164300'},
	])('finds $name', ({original, file}) => {
		expect(copiedValues(text(original), text(file)).values).toEqual([expect.stringMatching(/^line 1: an /)]);
	});

	it.each([
		{name: 'a whole amount', original: ':61:2610021002D1250,NTRF', file: 'b;1250;EUR'},
		{name: 'an amount the original may hold', original: 'b;1250;EUR', file: '1250,00'},
		{name: 'a compact date', original: '20261002;a', file: '20261002;b'},
	])('leaves $name to be read, as it may be something else', ({original, file}) => {
		expect(copiedValues(text(original), text(file))).toEqual({
			values: [],
			toRead: [expect.stringMatching(/^line 1: an /)],
		});
	});

	it('finds nothing when only dates and zero amounts are the same', () => {
		expect(copiedValues(text('02.10.2026;0,00;Zöllner;-33,36'), text('02.10.2026;0,00;Example;-27,45'))).toEqual({
			values: [],
			toRead: [],
		});
	});

	it('reads a UTF-16 file, and refuses an archive', () => {
		const utf16 = statementFile('at/erste-at/csv-utf16');
		const {values, toRead} = copiedValues(utf16, utf16);
		expect([values.length > 0, toRead.length > 0]).toEqual([true, true]);
		const archive = createZip([{name: 'a.csv', content: 'a;33,36'}]);
		expect(() => copiedValues(archive, text('a;33,36'))).toThrow('Open the archive');
	});

	it.each(
		filesWispReads()
			.filter(({expected}) => expected.files === undefined)
			.map((file) => [file.id, file] as const),
	)('finds every amount of 100 or more copied from %s', (_, {bytes, expected}) => {
		const amounts = new Set(
			expected.statements
				.flatMap(({rows}) => rows.map(({amount}) => amount.replace('-', '')))
				.filter((amount) => Number(amount) >= 100),
		);
		const missed = [...amounts].filter((amount) => {
			const {values, toRead} = copiedValues(bytes, text(`x;${amount}`));
			return values.length + toRead.length === 0;
		});
		expect(missed).toEqual([]);
	});
});
