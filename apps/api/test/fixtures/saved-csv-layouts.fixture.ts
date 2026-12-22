import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import type {CsvLayout, CsvTextTable} from '@modules/file-import/parsers/csv-layout';
import {readCsvLayout} from '@modules/file-import/parsers/csv-layout-reader';
import {parseFile} from '@modules/file-import/parsers/parse-file';
import {ParseRefusal} from '@modules/file-import/parsers/parse-result';

export const file = (text: string) => Buffer.from(text, 'latin1');

export const fixture = (name: string) => readFileSync(join(__dirname, 'file-import', name)).toString('latin1');

export function refusal(text: string | Buffer, owned: CsvLayout[] = []): {code: string; layout: string | null} {
	try {
		parseFile(typeof text === 'string' ? file(text) : text, owned);
	} catch (error) {
		if (error instanceof ParseRefusal) return {code: error.code, layout: error.layout};
		throw error;
	}
	throw new Error('The file was read');
}

export function ownedRefusal(text: string, layouts: CsvLayout[]): {code: string; layout: string | null} {
	try {
		const read = readCsvLayout(file(text), layouts, {owned: true, today: '2026-11-13'});
		throw new Error(read ? 'The file was read' : 'No layout claimed the file');
	} catch (error) {
		if (error instanceof ParseRefusal) return {code: error.code, layout: error.layout};
		throw error;
	}
}

export const DEBIT_CREDIT: CsvLayout & CsvTextTable = {
	id: 'learned-debit-credit',
	bank: 'Example Bank',
	recognize: {
		header: ['Buchungstag', 'Valuta', 'Auftraggeber/Empfänger', 'Verwendungszweck', 'Soll', 'Haben', 'Währung'],
	},
	delimiter: ';',
	quote: '"',
	encoding: 'utf-8',
	skipBefore: 3,
	decimalMark: ',',
	amountStyle: {thousandsSeparator: '.'},
	dateFormat: 'DD.MM.YYYY',
	accountIbanLine: 1,
	currency: {column: 6},
	bookingDate: 0,
	valueDate: 1,
	amount: {kind: 'debitCredit', debitColumn: 4, creditColumn: 5},
	counterpartyName: 2,
	description: [3],
};
export const BALANCE: CsvLayout & CsvTextTable = {
	id: 'learned-balance',
	bank: 'Example Bank',
	recognize: {header: ['Date', 'Description', 'Type', 'Amount', 'Balance']},
	delimiter: ',',
	quote: '"',
	encoding: 'utf-8',
	decimalMark: '.',
	amountStyle: {thousandsSeparator: ','},
	dateFormat: 'DD/MM/YYYY',
	currency: {fixed: 'GBP'},
	bookingDate: 0,
	amount: {kind: 'signed', column: 3},
	balance: {column: 4, when: 'after'},
	description: [1],
};
export const HEADERLESS: CsvLayout & CsvTextTable = {
	id: 'learned-headerless',
	bank: 'Example Bank',
	recognize: {columnCount: 4},
	delimiter: ';',
	quote: '"',
	encoding: 'utf-8',
	decimalMark: '.',
	dateFormat: 'YYYY-MM-DD',
	currency: {column: 2},
	bookingDate: 0,
	amount: {kind: 'signed', column: 1},
	description: [3],
};
export const ROWS_OF = (layout: CsvLayout, text: string | Buffer, today = '2026-11-13') =>
	readCsvLayout(typeof text === 'string' ? file(text) : text, [layout], {owned: true, today})?.statements.map(
		({accountIban, bank, accountCurrency, rows}) => ({
			accountIban,
			bank,
			accountCurrency,
			rows: rows.map(({bookingDate, amount, balanceAfter}) => [bookingDate, amount, balanceAfter]),
		}),
	) ?? null;
