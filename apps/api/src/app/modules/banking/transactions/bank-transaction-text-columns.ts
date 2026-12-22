import type {CreditDebitIndicator} from '../bank-transaction-direction';
import {getBankTransactionDisplayDescription} from '../bank-transaction-display';
import {getBankTransactionMerchantKey} from '../categorization/bank-transaction-merchant-key';

type BankTransactionText = {
	description?: string | null;
	counterpartyName?: string | null;
	transactionType?: string | null;
	creditDebitIndicator: CreditDebitIndicator;
};

export function deriveBankTransactionTextColumns(transaction: BankTransactionText): {
	displayDescription: string;
	merchantKey: string | null;
} {
	return {
		displayDescription: getBankTransactionDisplayDescription(transaction),
		merchantKey: getBankTransactionMerchantKey(transaction),
	};
}
