import type {CsvLayout} from '../csv-layout';

export const PL_LAYOUTS: readonly CsvLayout[] = [
	{
		id: 'mbank-pl',
		bank: 'mBank',
		recognize: {header: ['#Data operacji', '#Opis operacji', '#Rachunek', '#Kategoria', '#Kwota', '']},
		delimiter: ';',
		quote: '"',
		encoding: 'windows-1250',
		// mBank: the bank's address, the customer, the period, the filters, a note and the totals per currency: the
		// file names no account.
		skipBefore: 17,
		decimalMark: ',',
		// mBank: amounts end in their currency code (`-12,50 PLN`).
		amountStyle: {thousandsSeparator: ' '},
		dateFormat: 'YYYY-MM-DD',
		currency: {fixed: 'PLN'},
		bookingDate: 0,
		amount: {kind: 'signed', column: 4},
		description: [1],
	},
];
