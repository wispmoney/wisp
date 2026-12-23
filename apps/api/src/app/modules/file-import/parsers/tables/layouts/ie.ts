import type {CsvLayout} from '../csv-layout';

export const IE_LAYOUTS: readonly CsvLayout[] = [
	{
		id: 'aib-ie',
		bank: 'AIB',
		recognize: {
			header: [
				'Posted Account',
				'Posted Transactions Date',
				'Description1',
				'Description2',
				'Description3',
				'Debit Amount',
				'Credit Amount',
				'Balance',
				'Posted Currency',
				'Transaction Type',
				'Local Currency Amount',
				'Local Currency',
			],
		},
		delimiter: ',',
		quote: '"',
		encoding: 'windows-1252',
		decimalMark: '.',
		amountStyle: {thousandsSeparator: null},
		dateFormat: 'DD/MM/YYYY',
		// AIB: a sort code and account number, not an IBAN: one account per file.
		oneAccountColumn: 0,
		currency: {column: 8},
		bookingDate: 1,
		amount: {kind: 'debitCredit', debitColumn: 5, creditColumn: 6},
		balance: {column: 7, when: 'after'},
		description: [2, 3, 4],
	},
];
