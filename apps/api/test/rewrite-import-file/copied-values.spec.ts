import {createWorkbook} from '../fixtures/statement-file.fixture';
import {copiedValues} from './copied-values';

const ORIGINAL = createWorkbook([
	['Cuenta', 'NL91ABNA0417164300'],
	['Fecha', 'Concepto', 'Importe'],
	[46297, 'Compra Zöllner', -33.36],
	[46298, 'Recibo 7740912', 1250],
	[46299, 'Traspaso', 12345],
]);

describe('copiedValues', () => {
	it('names what a new workbook shares with its original by place and size, never by value', () => {
		const file = createWorkbook([
			['Cuenta', 'NL91 ABNA 0417 1643 00'],
			['Fecha', 'Concepto', 'Importe'],
			[46297, 'Compra Example', 33.36],
			[46301, 'Recibo ref7740912', 12345],
			[46302, 'ZOLLNER', -4.5],
		]);

		expect(copiedValues(ORIGINAL, file)).toEqual({
			values: [
				'row 1, column 2: an account number, 18 characters',
				'row 3, column 3: an amount, 4 digits',
				'row 4, column 2: a number, 7 digits',
				'row 4, column 3: an amount, 7 digits',
			],
			words: [
				'row 1, column 1: a word, 6 letters starting with “c”',
				'row 2, column 1: a word, 5 letters starting with “f”',
				'row 2, column 2: a word, 8 letters starting with “c”',
				'row 2, column 3: a word, 7 letters starting with “i”',
				'row 3, column 2: a word, 6 letters starting with “c”',
				'row 4, column 2: a word, 6 letters starting with “r”',
				'row 5, column 2: a word, 7 letters starting with “z”',
			],
		});
	});

	it('compares a text file with a workbook, amounts written either way', () => {
		const file = Buffer.from('Datum;Betrag\n02.10.2026;"-33,36"\n03.10.2026;1.250,00\n04.10.2026;0,00\n');

		expect(copiedValues(ORIGINAL, file)).toEqual({
			values: ['line 2: an amount, 4 digits', 'line 3: an amount, 6 digits'],
			words: [],
		});
	});

	it('finds nothing when only dates and zero amounts are the same', () => {
		const original = Buffer.from('02.10.2026;0,00;Zöllner;-33,36\n');
		const file = Buffer.from('02.10.2026;0,00;Example;-27,45\n');

		expect(copiedValues(original, file)).toEqual({values: [], words: []});
	});
});
