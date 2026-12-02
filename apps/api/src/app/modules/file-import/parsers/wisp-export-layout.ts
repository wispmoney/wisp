import {WISP_EXPORT_HEADER} from '../../banking/export/wisp-export-header';
import type {CsvLayout} from './csv-layout';

/** The bank name the rows of a Wisp export's account without an IBAN go by when imported again. */
export const WISP_EXPORT_BANK = 'Wisp';

const column = (name: (typeof WISP_EXPORT_HEADER)[number]) => WISP_EXPORT_HEADER.indexOf(name);

/** Reads Wisp's own transactions CSV back, so an export imports into any account. */
export const WISP_EXPORT_LAYOUT: CsvLayout = {
	id: 'wisp-export',
	bank: WISP_EXPORT_BANK,
	recognize: {header: [...WISP_EXPORT_HEADER]},
	delimiter: ',',
	quote: '"',
	encoding: 'utf-8',
	decimalMark: '.',
	dateFormat: 'YYYY-MM-DD',
	accountIban: column('Account IBAN'),
	accountIbanMayBeBlank: true,
	accountNameColumn: column('Account'),
	formulaGuard: true,
	currency: {column: column('Currency')},
	bookingDate: column('Booking date'),
	valueDate: column('Value date'),
	transactionDate: column('Transaction date'),
	amount: {kind: 'signed', column: column('Amount')},
	pendingColumn: column('Status'),
	counterpartyName: column('Counterparty'),
	counterpartyIban: column('Counterparty IBAN'),
	description: [column('Description')],
};
