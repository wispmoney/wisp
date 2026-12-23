import {LayoutAnswer} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';

import {createWorkbook} from '../fixtures/statement-file.fixture';
import {statementFile} from './import-files';

export const DEBIT_CREDIT_CSV = statementFile('any-bank/csv-debit-credit');
export const BALANCE_CSV = statementFile('any-bank/csv-balance-column');
export const HEADERLESS_CSV = statementFile('any-bank/csv-headerless');
export const TYPOGRAPHIC_MINUS_WORKBOOK = statementFile('es/santander-es/xlsx-typographic-minus');
export const WORKBOOK = createWorkbook([
	['Example statement'],
	['Date', 'Details', 'Amount'],
	[46083, 'Example Shop', -12.5],
	[46084, 'Example Employer', 2500],
]);
export const WEB_PAGE_TABLE = statementFile('es/openbank/html-table');
export const CARD_CSV = Buffer.from(
	[
		'Date,Merchant,Details,Amount',
		'02/03/2026,Example Shop,Card purchase,12.50',
		'03/03/2026,Example Cafe,Card purchase,4.20',
		'05/03/2026,Example Bank,Repayment,-20.00',
		'',
	].join('\n'),
);
export const SETTLEMENT_CSV = Buffer.from(
	[
		'Purchased,Settled,Merchant,Amount',
		'02/10/2026,10-03,Example Shop,-12.50',
		'04/10/2026,10-06,Example Cafe,-4.20',
		'',
	].join('\n'),
);

export function accountNamesFile(names: readonly string[]): Buffer {
	const rows = [
		['01/11/2026', 'Example Employer', 'salary', '0.00', '2500.00'],
		['02/11/2026', 'Transfer : Credit Card', 'card payment', '150.00', '0.00'],
		['02/11/2026', 'Transfer : Checking', 'card payment', '0.00', '150.00'],
		['03/11/2026', 'Example Shop', '', '42.10', '0.00'],
	];
	return Buffer.from(
		[
			'"Account","Date","Payee","Memo","Outflow","Inflow"',
			...rows.map((row, index) => [names[index % names.length], ...row].map((cell) => `"${cell}"`).join(',')),
			'',
		].join('\n'),
	);
}

export const ANSWER: Record<
	| 'debitCredit'
	| 'balance'
	| 'headerless'
	| 'workbook'
	| 'webPageTable'
	| 'accountNames'
	| 'card'
	| 'settlement'
	| 'typographicMinus',
	LayoutAnswer
> = {
	typographicMinus: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: 1,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: ',',
		thousandsSeparator: '.',
		currency: {column: 5},
		balance: {column: 4, when: 'after'},
		counterpartyName: null,
		counterpartyAccount: null,
		description: [2],
		account: {line: 1},
	},
	settlement: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 1,
		valueDate: null,
		transactionDate: 0,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [],
		account: null,
	},
	card: {
		bankName: 'Example Card',
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
	accountNames: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 1,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'debitCredit', moneyOutColumn: 4, moneyInColumn: 5},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [3],
		account: {column: 0},
	},
	debitCredit: {
		bankName: 'Example Bank',
		dateFormat: 'DD.MM.YYYY',
		bookingDate: 0,
		valueDate: 1,
		transactionDate: null,
		pending: null,
		amount: {kind: 'debitCredit', moneyOutColumn: 4, moneyInColumn: 5},
		decimalMark: ',',
		thousandsSeparator: '.',
		currency: {column: 6},
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [3],
		account: {line: 1},
	},
	balance: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: ',',
		currency: null,
		balance: {column: 4, when: 'after'},
		counterpartyName: null,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
	headerless: {
		bankName: null,
		dateFormat: 'YYYY-MM-DD',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 1},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: {column: 2},
		balance: null,
		counterpartyName: null,
		counterpartyAccount: null,
		description: [3],
		account: null,
	},
	workbook: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 2},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: {code: 'EUR'},
		balance: null,
		counterpartyName: null,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
	webPageTable: {
		bankName: 'Openbank',
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 1,
		valueDate: 3,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 7},
		decimalMark: ',',
		thousandsSeparator: '.',
		currency: null,
		balance: {column: 9, when: 'after'},
		counterpartyName: null,
		counterpartyAccount: null,
		description: [5],
		account: null,
	},
};
