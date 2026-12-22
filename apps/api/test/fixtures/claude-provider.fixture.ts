import type {AiUsageRecorder} from '@core/anthropic/ai-usage-recorder.service';
import {ConfigurationService} from '@core/config/config.service';
import type {BraveSearchBudget} from '@modules/banking/categorization/limits/brave-search-budget.service';
import {type BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

export const ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a1';

export function claudeProvider(overrides: Record<string, unknown> = {}) {
	const create = jest.fn();
	const search = jest.fn();
	const config = {
		get: (key: string) =>
			({
				ANTHROPIC_API_KEY: 'synthetic-api-key',
				AI_CATEGORIZATION_MODEL: 'claude-sonnet-5-5',
				AI_CATEGORIZATION_EFFORT: 'high',
				MERCHANT_IDENTIFICATION_MODEL: 'claude-sonnet-5-5',
				MERCHANT_IDENTIFICATION_EFFORT: 'high',
				...overrides,
			})[key],
	} as unknown as ConfigurationService;
	const webSearch = {search} as unknown as BraveWebSearchClient;
	const usage = {record: jest.fn()} as unknown as AiUsageRecorder;
	const searchBudget = {take: jest.fn().mockResolvedValue(true)} as unknown as BraveSearchBudget;
	return {
		provider: new ClaudeBankTransactionCategorizationProvider(config, webSearch, usage, searchBudget, {
			messages: {create},
		} as never),
		create,
		search,
	};
}

export function apiError(status: number, type: string, message: string) {
	return {status, type, message: `${status} ${message}`, error: {type: 'error', error: {type, message}}};
}

export const CREDIT_BALANCE_TOO_LOW =
	'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
