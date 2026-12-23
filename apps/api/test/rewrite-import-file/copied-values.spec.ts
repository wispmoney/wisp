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
				'row 1, column 1: a word or code, 6 characters starting with “c”',
				'row 2, column 1: a word or code, 5 characters starting with “f”',
				'row 2, column 2: a word or code, 8 characters starting with “c”',
				'row 2, column 3: a word or code, 7 characters starting with “i”',
				'row 3, column 1: an account number or reference, 5 digits',
				'row 3, column 2: a word or code, 6 characters starting with “c”',
				'row 4, column 2: a word or code, 6 characters starting with “r”',
				'row 5, column 2: a word or code, 7 characters starting with “z”',
			],
		});
	});

	it.each([
		{name: 'an amount after a comma', original: 'a,33.36,EUR', file: 'b,-33.36,CHF'},
		{name: 'an amount after another number and a comma', original: 'a;33,36', file: '7,33.36,1'},
		{name: 'a grouped amount', original: '1.250,00', file: '1\u00a0250,00'},
		{name: 'a decimal amount written as a whole one', original: `12'345.00`, file: 'a;12345'},
		{name: 'an amount after a number and a space', original: 'a;REF 12 250,33', file: 'b;250,33'},
		{name: 'an amount with more decimals', original: 'a;33.3600', file: 'b;33.36'},
		{name: 'an IBAN and its account number', original: 'NL91ABNA0417164300', file: 'x 0417164300'},
		{name: 'an account moved to another bank', original: 'DE89370400440532013000', file: 'DE12500105170532013000'},
		{name: 'a number inside a longer one', original: '7740912', file: '99774091255'},
		{name: 'a reference beside other digits', original: 'a 7740912 02.10', file: 'b 7740912 05.11'},
		{name: 'a card number beside other digits', original: '4000 1234 5678 9010 02', file: '4000 1234 5678 9010 07'},
	])('finds $name', ({original, file}) => {
		expect(copiedValues(text(original), text(file)).values).toContainEqual(expect.stringMatching(/^line 1: an /));
	});

	it.each([
		{name: 'a whole amount', original: ':61:2610021002D1250,NTRF', file: 'b;1250;EUR'},
		{name: 'an amount the original may hold', original: 'b;1250;EUR', file: '1250,00'},
		{name: 'a compact date', original: '20261002;a', file: '20261002;b'},
		{name: 'a compact date with its day first', original: '07122021;a', file: '07122021;b'},
		{name: 'the same digits within two numbers', original: 'Tel 06 12 34 56 78 02', file: 'Nr 06 12 34 56 78 11'},
		{name: 'a code of letters and digits', original: 'R5T8K2M9QX', file: 'a;R5T8K2M9QX'},
	])('leaves $name to be read, as it may be something else', ({original, file}) => {
		expect(copiedValues(text(original), text(file))).toEqual({
			values: [],
			toRead: [expect.stringMatching(/^line 1: an? /)],
		});
	});

	it.each(['02.10.2026', '2.10.2026', '2-1-2026', '2/10/2026', '2026.10.02.'])(
		'finds nothing when only the date %s and a zero amount are the same',
		(date) => {
			const original = text(`${date};0,00;Zöllner;-33,36`);

			expect(copiedValues(original, text(`${date};0,00;Example;-27,45`))).toEqual({values: [], toRead: []});
		},
	);

	it('leaves an OFX time to be read', () => {
		const ofx = text('<OFX><DTPOSTED>20261002120000.000[-5:EST]');

		expect(copiedValues(ofx, ofx).values).toEqual([]);
	});

	it('compares the content of XML files, not their tags', () => {
		const xml = (amount: string) =>
			text('<?xml version="1.0"?>', `<Doc xmlns="iso:20022:camt.001.02"><Amt>${amount}</Amt></Doc>`);

		expect(copiedValues(xml('33.36'), xml('27.45'))).toEqual({values: [], toRead: []});
		expect(copiedValues(xml('33.36'), xml('33.36')).values).toEqual(['line 2: an amount, 4 digits']);
		expect(copiedValues(xml('33.36'), xml('<![CDATA[33.36]]>')).values).toEqual(['line 2: an amount, 4 digits']);
	});

	it('leaves a workbook date with a time to be read', () => {
		const file = createWorkbook([[46297.604]]);

		expect(copiedValues(file, file)).toEqual({values: [], toRead: ['row 1, column 1: an amount, 7 digits']});
	});

	it('reads a UTF-16 file', () => {
		const file = statementFile('at/erste-at/csv-utf16');

		expect(copiedValues(file, file).values).not.toEqual([]);
	});

	it('refuses an archive', () => {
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
