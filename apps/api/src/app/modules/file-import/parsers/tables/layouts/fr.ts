import type {CsvLayout} from '../csv-layout';

export const FR_LAYOUTS: readonly CsvLayout[] = [
	{
		id: 'la-banque-postale-fr',
		bank: 'La Banque Postale',
		recognize: {header: ['Date', 'Libellé', 'Montant(EUROS)', 'Montant(FRANCS)']},
		delimiter: ';',
		quote: '"',
		encoding: 'windows-1252',
		// La Banque Postale: the account number (no IBAN), its type and currency, the date and the balance: the file
		// names no account.
		skipBefore: 6,
		decimalMark: ',',
		amountStyle: {thousandsSeparator: ' '},
		dateFormat: 'DD/MM/YYYY',
		currency: {fixed: 'EUR'},
		bookingDate: 0,
		amount: {kind: 'signed', column: 2},
		description: [1],
	},
];
