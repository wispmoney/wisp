import type {BankTransactionCategoryDefinition} from '@wisp/contracts';

import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from './bank-transaction-categorization.types';

export const BANK_TRANSACTION_CATEGORIZATION_PROVIDER = Symbol('BANK_TRANSACTION_CATEGORIZATION_PROVIDER');

export interface BankTransactionCategorizationProvider {
	categorize(
		transactions: readonly BankTransactionCategorizationInput[],
		categories: readonly BankTransactionCategoryDefinition[],
		options: {accountId: string; searchQuery?: string; followUpAllowed?: () => Promise<boolean>},
	): Promise<readonly BankTransactionCategorizationResult[]>;
}

export class BankTransactionCategorizationProviderError extends Error {
	constructor(
		message: string,
		readonly retryable: boolean,
	) {
		super(message);
		this.name = 'BankTransactionCategorizationProviderError';
	}
}

export class BankTransactionCategorizationUnavailableError extends BankTransactionCategorizationProviderError {
	constructor() {
		super('Claude categorization is temporarily unavailable.', true);
		this.name = 'BankTransactionCategorizationUnavailableError';
	}
}
