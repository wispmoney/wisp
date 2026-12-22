import {jest} from '@jest/globals';

import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

type ModelAnswer = Partial<Omit<BankTransactionCategorizationResult, 'correlationId'>>;

export const MODEL_ANSWER = {
	category: 'EATING_OUT',
	confidence: 0.875,
	provider: 'claude-api',
	model: 'test-model',
} as const satisfies ModelAnswer;

export function mockModelAnswers() {
	const categorize = jest.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize');

	function answerWith(answer: ModelAnswer = {}): void {
		categorize.mockReset();
		categorize.mockImplementation(async (inputs: readonly BankTransactionCategorizationInput[]) =>
			inputs.map(({correlationId}) => ({correlationId, ...MODEL_ANSWER, ...answer})),
		);
	}

	function inputs(): Map<string, BankTransactionCategorizationInput> {
		return new Map(
			categorize.mock.calls.flatMap(([rows]) => rows.map((input) => [input.correlationId, input] as const)),
		);
	}

	return {categorize, answerWith, inputs};
}
