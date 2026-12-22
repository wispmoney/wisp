import {BANK_TRANSACTION_CASH_FLOW_TREATMENTS} from './bank-transaction-financial-event';
import {getBankTransactionCashFlowTreatment, isPendingStatus} from './bank-transaction-row-rules';

describe('bank transaction row rules', () => {
	it.each([
		['a currency exchange', {financialEventType: 'CURRENCY_EXCHANGE'}],
		['an own transfer', {ownTransferEvidence: 'IBAN'}],
	] as const)('treats %s as internal, whatever its direction', (_case, row) => {
		expect(getBankTransactionCashFlowTreatment(row, 'EXPENSE')).toBe(
			BANK_TRANSACTION_CASH_FLOW_TREATMENTS.INTERNAL,
		);
	});

	it.each([
		['INCOME', BANK_TRANSACTION_CASH_FLOW_TREATMENTS.INCOME],
		['EXPENSE', BANK_TRANSACTION_CASH_FLOW_TREATMENTS.EXPENSE],
	] as const)('treats a %s row without an event or own transfer by its direction', (direction, treatment) => {
		expect(
			getBankTransactionCashFlowTreatment({financialEventType: null, ownTransferEvidence: null}, direction),
		).toBe(treatment);
	});

	it.each([
		['PDNG', true],
		[' pdng ', true],
		['BOOK', false],
		['', false],
		[null, false],
		[undefined, false],
	])('reads the status %j as pending: %s', (status, pending) => {
		expect(isPendingStatus(status)).toBe(pending);
	});
});
