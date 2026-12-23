import type {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {toImportedRowSnapshot, toTransactionInput} from './row-conversion';

const BANK_FIELDS = {
	valueDate: '2026-03-15',
	transactionDate: '2026-03-13',
	creditDebitIndicator: 'CRDT',
	currency: 'USD',
	entryReference: 'EXAMPLE-REF-1',
	counterpartyName: 'Example Shop',
	counterpartyIban: 'NL91ABNA0417164300',
	remittanceInformation: 'Example invoice 1',
	description: 'Example Shop invoice',
	bankTransactionCode: 'PMNT',
	bankTransactionSubCode: 'RCDT',
	referenceNumber: 'EXAMPLE-NUMBER-1',
};

describe('a transaction kept as an imported row and added back', () => {
	it.each([
		{given: 'a booking date', dates: {bookingDate: '2026-03-14'}, unset: []},
		{
			given: 'no booking date',
			dates: {bookingDate: BANK_FIELDS.valueDate, bookingDateFilled: true},
			unset: ['bookingDate'],
		},
	])('keeps every field the row holds, with $given', ({dates, unset}) => {
		const stored = {
			bookingDateFilled: false,
			...BANK_FIELDS,
			...dates,
			amount: '12.50000000',
			balanceAfterAmount: '100.25000000',
		};

		const row = toImportedRowSnapshot(stored as BankTransaction);
		const addedBack = toTransactionInput(row, 'EUR');

		expect(Object.keys(row).filter((field) => row[field as keyof typeof row] == null)).toEqual(unset);
		expect(addedBack).toEqual({
			...BANK_FIELDS,
			...dates,
			amount: '12.50',
			balanceAfterAmount: '100.25',
			balanceAfterCurrency: 'EUR',
			status: 'BOOK',
		});
	});
});
