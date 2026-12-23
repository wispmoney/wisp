import type {CsvLayout} from '../csv-layout';

export const SE_LAYOUTS: readonly CsvLayout[] = [
	{
		id: 'nordea-se',
		bank: 'Nordea',
		recognize: {
			header: ['Bokföringsdag', 'Belopp', 'Avsändare', 'Mottagare', 'Namn', 'Rubrik', 'Saldo', 'Valuta', ''],
		},
		delimiter: ';',
		quote: '"',
		encoding: 'windows-1252',
		decimalMark: ',',
		amountStyle: {thousandsSeparator: ' '},
		dateFormat: 'YYYY/MM/DD',
		// Nordea: Avsändare and Mottagare hold Swedish account numbers, the holder's on one side: the file names no
		// account.
		currency: {column: 7},
		bookingDate: 0,
		amount: {kind: 'signed', column: 1},
		balance: {column: 6, when: 'after'},
		counterpartyName: 4,
		description: [5],
	},
	{
		id: 'handelsbanken-se',
		bank: 'Handelsbanken',
		recognize: {header: ['Reskontradatum', 'Transaktionsdatum', 'Text', 'Belopp', 'Saldo']},
		source: 'xlsx',
		// Handelsbanken: the bank, the time of the export, the account, its kind and the period: the file names no
		// account.
		skipBefore: 5,
		decimalMark: '.',
		amountStyle: {thousandsSeparator: null},
		dateFormat: 'YYYY-MM-DD',
		currency: {fixed: 'SEK'},
		bookingDate: 0,
		transactionDate: 1,
		amount: {kind: 'signed', column: 3},
		balance: {column: 4, when: 'after'},
		description: [2],
	},
];
