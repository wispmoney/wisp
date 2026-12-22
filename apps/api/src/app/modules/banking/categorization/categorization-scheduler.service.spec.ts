import {
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from './bank-transaction-categorization.provider';
import {categorizationRetryDelay} from './categorization-scheduler.service';

describe('categorizationRetryDelay', () => {
	it.each([
		{attempt: 1, error: new BankTransactionCategorizationUnavailableError(), delay: 60_000},
		{attempt: 2, error: new BankTransactionCategorizationUnavailableError(), delay: 120_000},
		{attempt: 3, error: new BankTransactionCategorizationUnavailableError(), delay: 300_000},
		{attempt: 4, error: new BankTransactionCategorizationUnavailableError(), delay: 600_000},
		{attempt: 5, error: new BankTransactionCategorizationUnavailableError(), delay: 1_200_000},
		{attempt: 1, error: new BankTransactionCategorizationProviderError('synthetic 503', true), delay: 1_000},
		{attempt: 2, error: new BankTransactionCategorizationProviderError('synthetic 503', true), delay: 2_000},
		{attempt: 3, error: new BankTransactionCategorizationProviderError('synthetic 503', true), delay: -1},
		{attempt: 1, error: new Error('synthetic database error'), delay: 1_000},
		{attempt: 3, error: new Error('synthetic database error'), delay: -1},
	])(
		'retries failed attempt $attempt of a categorize job ($error.name) after $delay ms',
		({attempt, error, delay}) => {
			expect(categorizationRetryDelay(attempt, error)).toBe(delay);
		},
	);
});
