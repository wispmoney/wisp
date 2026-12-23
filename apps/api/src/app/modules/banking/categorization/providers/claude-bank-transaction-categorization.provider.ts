import Anthropic from '@anthropic-ai/sdk';
import type {
	Message,
	MessageCreateParamsNonStreaming,
	TextBlockParam,
	Tool,
} from '@anthropic-ai/sdk/resources/messages';
import {Injectable, Logger, Optional} from '@nestjs/common';
import {
	BANK_TRANSACTION_CATEGORIES,
	type BankTransactionCategory,
	type BankTransactionCategoryDefinition,
} from '@wisp/contracts';
import {z} from 'zod';

import {AiUsageCall, AiUsageRecorder} from '@core/anthropic/ai-usage-recorder.service';
import {formatClaudeUsage} from '@core/anthropic/claude-usage';
import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';

import {normalizeBankTransactionText} from '../../bank-transaction-display';
import {BANK_TRANSACTION_TYPES} from '../../bank-transaction-type';
import {isHostname} from '../../banking.utils';
import {type MerchantSearch, toCategorizationRequestTransaction} from '../bank-transaction-categorization-input.schema';
import {
	BANK_TRANSACTION_CATEGORIZATION_MAX_SEARCH_TRACE_ITEMS,
	BANK_TRANSACTION_CATEGORIZATION_MAX_WEB_SEARCH_QUERY_LENGTH,
} from '../bank-transaction-categorization.constants';
import {
	BankTransactionCategorizationProvider,
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from '../bank-transaction-categorization.provider';
import {
	BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES,
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
	BankTransactionCategorizationSearchTrace,
	MERCHANT_KINDS,
	MERCHANT_SITE_VERDICTS,
	MerchantIdentification,
	MerchantIdentificationInput,
	MerchantSiteCheck,
	MerchantSiteCheckInput,
} from '../bank-transaction-categorization.types';
import {BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE} from '../categorization-queue.constants';
import {CURRENCY_BY_COUNTRY} from '../country-currency';
import {BraveSearchBudget} from '../limits/brave-search-budget.service';
import {BraveWebSearchClient, BraveWebSearchError} from './brave-web-search.client';
import contract from './claude-categorization-contract.json';
import merchantContract from './claude-merchant-contract.json';
import siteContract from './claude-merchant-site-contract.json';

const categorizationResponseSchema = z
	.object({
		lookUpMerchant: z.boolean(),
		classifications: z.array(
			z
				.object({
					correlationId: z.string().min(1),
					category: z.enum(BANK_TRANSACTION_CATEGORIES),
					confidence: z.number().min(0).max(1),
					evidenceType: z.enum(BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES),
					suggestions: z.array(z.enum(BANK_TRANSACTION_CATEGORIES)),
				})
				.strict(),
		),
	})
	.strict();
const MAX_SUGGESTIONS = 3;

function suggestionsOf({
	category,
	suggestions,
}: {
	category: BankTransactionCategory;
	suggestions: BankTransactionCategory[];
}): {suggestions?: BankTransactionCategory[]} {
	if (category !== 'NEEDS_REVIEW') return {};
	const likely = [...new Set(suggestions)].filter((suggestion) => suggestion !== 'NEEDS_REVIEW');
	return likely.length ? {suggestions: likely.slice(0, MAX_SUGGESTIONS)} : {};
}

const searchTraceSchema = z.object({
	queries: z
		.array(
			z
				.string()
				.min(1)
				.max(BANK_TRANSACTION_CATEGORIZATION_MAX_WEB_SEARCH_QUERY_LENGTH)
				.regex(/^[^\u0000-\u001f\u007f]*$/),
		)
		.max(1),
	sourceDomains: z.array(z.string().refine(isHostname)).max(BANK_TRANSACTION_CATEGORIZATION_MAX_SEARCH_TRACE_ITEMS),
	evidenceType: z.enum(BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES),
});

const merchantIdentificationResponseSchema = z
	.object({
		merchants: z.array(
			z
				.object({
					correlationId: z.string().min(1),
					kind: z.enum(MERCHANT_KINDS),
					brand: z.string().nullable(),
					company: z.string().nullable(),
					domain: z.string().nullable(),
					domainConfident: z.boolean(),
				})
				.strict(),
		),
	})
	.strict();

const merchantSiteCheckResponseSchema = z
	.object({
		results: z.array(
			z.object({correlationId: z.string().min(1), verdict: z.enum(MERCHANT_SITE_VERDICTS)}).strict(),
		),
	})
	.strict();

const {instructions: CATEGORIZATION_INSTRUCTIONS, schema: categorizationResponseJsonSchema} = contract;
const CLAUDE_API = 'claude-api';
type SearchTrace = Omit<BankTransactionCategorizationSearchTrace, 'evidenceType'>;

type ClaudeClient = Pick<Anthropic, 'messages'>;
type ApiCall = {
	kind: 'categorize' | 'merchant identification' | 'merchant site check';
	items: number;
	usage: AiUsageCall;
};
type RequestInput = {correlationId: string};
type ClaudeEffort = NonNullable<NonNullable<MessageCreateParamsNonStreaming['output_config']>['effort']>;
const API_TIMEOUT_MS = 90_000;
// apps/api/docs/categorization.md, "Calls and failure handling": a refusal that clears without a code change leaves rows pending.
const UNAVAILABLE_STATUSES = new Set([401, 403, 429, 529]);
// Anthropic: an exhausted credit balance is a 400 with this text, or a billing error.
const CREDIT_BALANCE_PATTERN = /credit balance is too low/i;
// apps/api/docs/categorization.md, "Calls and failure handling": adaptive thinking shares this budget with the reply.
const CATEGORIZATION_MAX_TOKENS = 16_384;
// apps/api/docs/categorization.md, "Calls and failure handling": the answer is this tool's input, with an auto choice and one call asked.
const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput';
const STRUCTURED_OUTPUT_DESCRIPTION =
	'Use this tool to return your final response in the requested structured format. You MUST call this tool exactly once at the end of your response to provide the structured output.';
const PERSON_TRANSFER_CATEGORIES: ReadonlySet<string> = new Set(['TRANSFER_IN', 'TRANSFER_OUT']);
const REPLY_BLOCKS = new Set(['text', 'thinking', 'redacted_thinking']);

@Injectable()
export class ClaudeBankTransactionCategorizationProvider implements BankTransactionCategorizationProvider {
	private readonly logger = new Logger(ClaudeBankTransactionCategorizationProvider.name);
	private client?: ClaudeClient;
	private readonly model: string;
	private readonly effort: ClaudeEffort;
	private readonly merchantModel: string;
	private readonly merchantEffort: ClaudeEffort;
	private readonly apiKey?: string;

	constructor(
		configurationService: ConfigurationService,
		private readonly webSearch: BraveWebSearchClient,
		private readonly usage: AiUsageRecorder,
		private readonly searchBudget: BraveSearchBudget,
		@Optional() client?: ClaudeClient,
	) {
		this.model = configurationService.get('AI_CATEGORIZATION_MODEL');
		this.effort = configurationService.get('AI_CATEGORIZATION_EFFORT') as ClaudeEffort;
		this.merchantModel = configurationService.get('MERCHANT_IDENTIFICATION_MODEL');
		this.merchantEffort = configurationService.get('MERCHANT_IDENTIFICATION_EFFORT') as ClaudeEffort;
		this.apiKey = configurationService.get('ANTHROPIC_API_KEY');
		this.client = client;
	}

	async categorize(
		transactions: readonly BankTransactionCategorizationInput[],
		categories: readonly BankTransactionCategoryDefinition[],
		{
			accountId,
			searchQuery,
			followUpAllowed,
		}: {accountId: string; searchQuery?: string; followUpAllowed?: () => Promise<boolean>},
	): Promise<readonly BankTransactionCategorizationResult[]> {
		this.assertUniqueCorrelationIds(transactions);
		if (!transactions.length) return [];
		const requestTransactions = transactions.map((transaction, index) => ({
			...toCategorizationRequestTransaction(transaction),
			correlationId: String(index),
		}));
		try {
			const first = await this.callCategorize(accountId, categories, requestTransactions, transactions);
			const cardPaymentInReview =
				transactions.every(
					({transactionType, direction}) =>
						transactionType === BANK_TRANSACTION_TYPES.CARD_PAYMENT && direction === 'EXPENSE',
				) && first.results.some(({category}) => category === 'NEEDS_REVIEW');
			const lookUp =
				searchQuery &&
				(first.lookUpMerchant || cardPaymentInReview) &&
				!first.results.some(({category}) => PERSON_TRANSFER_CATEGORIES.has(category));
			const merchantSearch =
				lookUp && (await (followUpAllowed?.() ?? true)) && (await this.searchBudget.take(accountId))
					? await this.searchMerchant(searchQuery, this.searchCountry(transactions))
					: undefined;
			if (!merchantSearch) return first.results;
			const second = await this.callCategorize(
				accountId,
				categories,
				requestTransactions,
				transactions,
				merchantSearch,
			);
			return second.results;
		} catch (error) {
			throw this.callFailed(error);
		}
	}

	private async callCategorize(
		accountId: string,
		categories: readonly BankTransactionCategoryDefinition[],
		requestTransactions: readonly BankTransactionCategorizationInput[],
		transactions: readonly RequestInput[],
		merchantSearch?: MerchantSearch,
	): Promise<{lookUpMerchant: boolean; results: BankTransactionCategorizationResult[]}> {
		const answer = await this.callStructuredOutput(
			{
				kind: 'categorize',
				items: transactions.length,
				usage: merchantSearch
					? {accountId, kind: 'CATEGORIZE_AFTER_LOOKUP', searches: 1}
					: {accountId, kind: 'CATEGORIZE'},
			},
			this.createStructuredOutputRequest(
				this.createCategorizationSystem(categories),
				{transactions: requestTransactions, ...(merchantSearch && {merchantSearch})},
				categorizationResponseJsonSchema,
				CATEGORIZATION_MAX_TOKENS,
			),
		);
		const searchTrace = merchantSearch && {
			queries: [merchantSearch.query],
			sourceDomains: this.toSourceDomains(merchantSearch.results.map(({hostname}) => hostname)),
		};
		return this.parseResults(answer, transactions, searchTrace);
	}

	private searchCountry(transactions: readonly BankTransactionCategorizationInput[]): string | undefined {
		const country = transactions[0]?.ownerBank?.country;
		if (!country) return undefined;
		const ownCurrency = CURRENCY_BY_COUNTRY.get(country);
		return transactions.every(({ownerBank, currency}) => ownerBank?.country === country && currency === ownCurrency)
			? country
			: undefined;
	}

	private async searchMerchant(query: string, country?: string): Promise<MerchantSearch | undefined> {
		try {
			const results = await this.webSearch.search(query, country);
			return results.length ? {query, results} : undefined;
		} catch (error) {
			const reason = error instanceof BraveWebSearchError ? error.message : safeErrorName(error);
			this.logger.warn(`Merchant web search failed; keeping the answer without it: ${reason}`);
			return undefined;
		}
	}

	async identifyMerchants(
		merchants: readonly MerchantIdentificationInput[],
		accountId: string,
	): Promise<readonly MerchantIdentification[]> {
		if (merchants.length > merchantContract.maxMerchants) throw this.invalidResponseError();
		this.assertUniqueCorrelationIds(merchants);
		if (!merchants.length) return [];
		const input = {
			merchants: merchants.map((merchant, index) => ({
				correlationId: String(index),
				name: merchant.name,
				location: merchant.location,
				transactionType: merchant.transactionType,
				direction: merchant.direction,
				searchSourceDomains: merchant.searchSourceDomains.slice(0, merchantContract.maxSourceDomains),
			})),
		};
		try {
			const text = await this.callApi(
				{
					kind: 'merchant identification',
					items: merchants.length,
					usage: {accountId, kind: 'MERCHANT_IDENTIFICATION'},
				},
				this.createRequest(merchantContract.instructions, input, merchantContract.schema, 16384, {
					model: this.merchantModel,
					effort: this.merchantEffort,
				}),
			);
			return this.parseMerchants(this.parseJson(text), merchants);
		} catch (error) {
			throw this.callFailed(error);
		}
	}

	async checkMerchantSites(
		merchants: readonly MerchantSiteCheckInput[],
		accountId: string,
	): Promise<readonly MerchantSiteCheck[]> {
		if (merchants.length > siteContract.maxMerchants) throw this.invalidResponseError();
		this.assertUniqueCorrelationIds(merchants);
		if (!merchants.length) return [];
		const input = {
			merchants: merchants.map(({name, brand, domain, place, site}, index) => ({
				correlationId: String(index),
				name,
				brand,
				domain,
				place,
				site: {names: site.names, description: site.description, language: site.language},
			})),
		};
		try {
			const text = await this.callApi(
				{
					kind: 'merchant site check',
					items: merchants.length,
					usage: {accountId, kind: 'MERCHANT_SITE_CHECK'},
				},
				this.createRequest(siteContract.instructions, input, siteContract.schema, 16384, {
					model: this.merchantModel,
					effort: this.merchantEffort,
				}),
			);
			const validation = merchantSiteCheckResponseSchema.safeParse(this.parseJson(text));
			if (!validation.success) throw this.invalidResponseError();
			this.assertAnswersEach(merchants, validation.data.results);
			return validation.data.results.map(({correlationId, verdict}) => ({
				correlationId: merchants[Number(correlationId)].correlationId,
				verdict,
			}));
		} catch (error) {
			throw this.callFailed(error);
		}
	}

	private callFailed(error: unknown): BankTransactionCategorizationProviderError {
		if (this.isUnavailable(error)) return new BankTransactionCategorizationUnavailableError();
		if (
			error instanceof BankTransactionCategorizationProviderError &&
			!(error instanceof BankTransactionCategorizationUnavailableError)
		)
			return error;
		return new BankTransactionCategorizationProviderError('Claude categorization request failed.', true);
	}

	private createRequest(
		system: string | TextBlockParam[],
		input: object,
		schema: object,
		maxTokens: number,
		{model, effort}: {model: string; effort: ClaudeEffort} = {model: this.model, effort: this.effort},
	): MessageCreateParamsNonStreaming {
		return {
			model,
			max_tokens: maxTokens,
			system,
			messages: [{role: 'user', content: JSON.stringify(input)}],
			thinking: {type: 'adaptive'},
			output_config: {
				effort,
				format: {type: 'json_schema', schema: schema as Record<string, unknown>},
			},
		};
	}

	// Anthropic: a non-strict tool's input is not constrained to its schema.
	private createStructuredOutputRequest(
		system: TextBlockParam[],
		input: object,
		schema: object,
		maxTokens: number,
	): MessageCreateParamsNonStreaming {
		return {
			...this.createRequest(system, input, schema, maxTokens),
			output_config: {effort: this.effort},
			tools: [
				{
					name: STRUCTURED_OUTPUT_TOOL,
					description: STRUCTURED_OUTPUT_DESCRIPTION,
					input_schema: schema as Tool.InputSchema,
				},
			],
			tool_choice: {type: 'auto', disable_parallel_tool_use: true},
		};
	}

	private async callApi(call: ApiCall, request: MessageCreateParamsNonStreaming): Promise<string> {
		const response = await this.createMessage(call, request);
		if (response.content.some((block) => !REPLY_BLOCKS.has(block.type)) || this.ranServerTool(response))
			throw this.invalidResponseError();
		return this.replyText(response);
	}

	private async callStructuredOutput(call: ApiCall, request: MessageCreateParamsNonStreaming): Promise<unknown> {
		const response = await this.createMessage(call, request, 'tool_use');
		const calls = response.content.filter((block) => block.type === 'tool_use');
		if (
			calls.length !== 1 ||
			calls[0].name !== STRUCTURED_OUTPUT_TOOL ||
			response.content.some((block) => block.type !== 'tool_use' && !REPLY_BLOCKS.has(block.type)) ||
			this.ranServerTool(response)
		)
			throw this.invalidResponseError();
		return calls[0].input;
	}

	private ranServerTool(response: Message): boolean {
		return (response.usage.server_tool_use?.web_search_requests ?? 0) > 0;
	}

	private hasApi(): boolean {
		return !!this.apiKey || !!this.client;
	}

	private async createMessage(
		call: ApiCall,
		request: MessageCreateParamsNonStreaming,
		stopReason: 'end_turn' | 'tool_use' = 'end_turn',
	): Promise<Message> {
		if (!this.hasApi()) throw new BankTransactionCategorizationUnavailableError();
		const client =
			this.client ??
			(this.client = new Anthropic({
				apiKey: this.apiKey,
				maxRetries: 0,
				timeout: API_TIMEOUT_MS,
				logLevel: 'off',
			}));
		const startedAt = Date.now();
		const response = await client.messages.create(request);
		this.logger.log(formatClaudeUsage(call, request, response, Date.now() - startedAt));
		await this.usage.record(call.usage, request.model, response.usage);
		if (response.stop_reason !== stopReason) throw this.invalidResponseError();
		return response;
	}

	private replyText(response: Message): string {
		const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
		if (!text.trim()) throw this.invalidResponseError();
		return text;
	}

	private isUnavailable(error: unknown): boolean {
		if (error instanceof BankTransactionCategorizationUnavailableError) return true;
		if (error instanceof Anthropic.APIConnectionError)
			return !(error instanceof Anthropic.APIConnectionTimeoutError);
		const {
			status,
			type,
			message,
			error: body,
		} = (error ?? {}) as {
			status?: unknown;
			type?: unknown;
			message?: unknown;
			error?: {error?: {message?: unknown}};
		};
		if (typeof status !== 'number') return false;
		if (UNAVAILABLE_STATUSES.has(status) || status === 402 || type === 'billing_error') return true;
		// Anthropic: the SDK error's message repeats the body's, so either one can name the credit balance.
		return (
			status === 400 &&
			[body?.error?.message, message].some(
				(text) => typeof text === 'string' && CREDIT_BALANCE_PATTERN.test(text),
			)
		);
	}

	private toSourceDomains(values: unknown): string[] {
		const domains = new Set<string>();
		for (const value of Array.isArray(values) ? values : []) {
			if (typeof value !== 'string') continue;
			const hostname = value.toLowerCase().replace(/^www\./, '');
			if (isHostname(hostname) && domains.size < BANK_TRANSACTION_CATEGORIZATION_MAX_SEARCH_TRACE_ITEMS)
				domains.add(hostname);
		}
		return [...domains];
	}

	private parseJson(text: string): unknown {
		try {
			return JSON.parse(text);
		} catch {
			throw this.invalidResponseError();
		}
	}

	private parseResults(
		parsed: unknown,
		transactions: readonly RequestInput[],
		searchTrace?: SearchTrace,
	): {lookUpMerchant: boolean; results: BankTransactionCategorizationResult[]} {
		const validation = categorizationResponseSchema.safeParse(parsed);
		if (!validation.success) throw this.invalidResponseError();
		const {lookUpMerchant, classifications: items} = validation.data;
		const ids = new Set(items.map(({correlationId}) => correlationId));
		if (
			items.length !== transactions.length ||
			ids.size !== items.length ||
			transactions.some((_, index) => !ids.has(String(index)))
		)
			throw this.invalidResponseError();
		const results = items.map((item) => ({
			correlationId: transactions[Number(item.correlationId)].correlationId,
			category: item.category,
			confidence: item.confidence,
			provider: CLAUDE_API,
			model: this.model,
			...suggestionsOf(item),
			...(searchTrace
				? {searchTrace: this.parseSearchTrace({...searchTrace, evidenceType: item.evidenceType})}
				: {}),
		}));
		return {lookUpMerchant, results};
	}

	private parseSearchTrace(trace: SearchTrace & {evidenceType: unknown}): BankTransactionCategorizationSearchTrace {
		const validation = searchTraceSchema.safeParse(trace);
		if (!validation.success) throw this.invalidResponseError();
		return validation.data;
	}

	private parseMerchants(
		parsed: unknown,
		merchants: readonly MerchantIdentificationInput[],
	): MerchantIdentification[] {
		const validation = merchantIdentificationResponseSchema.safeParse(parsed);
		if (!validation.success) throw this.invalidResponseError();
		const items = validation.data.merchants;
		this.assertAnswersEach(merchants, items);
		return items.map((item) => {
			const named = item.kind === 'BUSINESS' || item.kind === 'PAYMENT_SERVICE';
			const brand = named ? this.toBrandName(item.brand) : null;
			const company = brand && item.kind === 'BUSINESS' ? (this.toBrandName(item.company) ?? brand) : brand;
			const domain = named
				? item.domain
						?.trim()
						.toLowerCase()
						.replace(/^www\./, '')
				: null;
			const validDomain = brand && domain && isHostname(domain) ? domain : null;
			return {
				correlationId: merchants[Number(item.correlationId)].correlationId,
				kind: item.kind,
				brand,
				company,
				domain: validDomain,
				domainConfident: !!validDomain && item.domainConfident,
			};
		});
	}

	private toBrandName(name: string | null): string | null {
		const normalized = normalizeBankTransactionText(name);
		return normalized && normalized.length <= merchantContract.maxBrandLength ? normalized : null;
	}

	// apps/api/docs/categorization.md, "Calls and failure handling": the cached prompt start stays byte-identical, with nothing per request.
	private createCategorizationSystem(categories: readonly BankTransactionCategoryDefinition[]): TextBlockParam[] {
		return [
			{type: 'text', text: CATEGORIZATION_INSTRUCTIONS},
			{
				type: 'text',
				text: JSON.stringify({
					categories: categories.map(({value, label, description}) => ({value, label, description})),
				}),
				cache_control: {type: 'ephemeral'},
			},
		];
	}

	private assertAnswersEach(sent: readonly RequestInput[], answers: readonly RequestInput[]): void {
		const ids = new Set(answers.map(({correlationId}) => correlationId));
		if (
			answers.length !== sent.length ||
			ids.size !== answers.length ||
			sent.some((_, index) => !ids.has(String(index)))
		)
			throw this.invalidResponseError();
	}

	private assertUniqueCorrelationIds(transactions: readonly RequestInput[]): void {
		if (
			transactions.length > BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE ||
			new Set(transactions.map(({correlationId}) => correlationId)).size !== transactions.length
		)
			throw this.invalidResponseError();
	}

	private invalidResponseError(): BankTransactionCategorizationProviderError {
		return new BankTransactionCategorizationProviderError(
			'Claude returned an invalid categorization response.',
			true,
		);
	}
}
