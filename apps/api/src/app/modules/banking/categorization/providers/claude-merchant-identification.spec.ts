import Anthropic from '@anthropic-ai/sdk';

import {createBankTransaction} from '../../../../../../test/fixtures/bank-transaction.fixture';
import {
	ACCOUNT_ID,
	CREDIT_BALANCE_TOO_LOW,
	apiError,
	claudeProvider,
} from '../../../../../../test/fixtures/claude-provider.fixture';
import {
	toBankTransactionCategorizationInput,
	toCategorizationSearch,
	toMerchantIdentificationName,
} from '../bank-transaction-categorization-input';
import {
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from '../bank-transaction-categorization.provider';
import merchantContract from './claude-merchant-contract.json';
import siteContract from './claude-merchant-site-contract.json';

describe('ClaudeBankTransactionCategorizationProvider', () => {
	describe('merchant identification', () => {
		const merchant = (correlationId = 'merchant-1') => ({
			correlationId,
			name: 'Example Shop',
			location: 'Example City',
			transactionType: 'CARD_PAYMENT',
			direction: 'EXPENSE' as const,
			searchSourceDomains: ['shop.example.test'],
		});
		const merchantResponse = (merchants: unknown[]) => ({
			stop_reason: 'end_turn',
			content: [{type: 'text', text: JSON.stringify({merchants})}],
			usage: {server_tool_use: {web_search_requests: 0}},
		});

		it('sends only merchant names with the merchant contract on its own model and effort, and keeps a well-formed official domain and a business’s company', async () => {
			const {provider, create} = claudeProvider({
				MERCHANT_IDENTIFICATION_MODEL: 'claude-opus-5-5',
				MERCHANT_IDENTIFICATION_EFFORT: 'medium',
			});
			create.mockResolvedValue(
				merchantResponse([
					{
						correlationId: '0',
						kind: 'BUSINESS',
						brand: ' Example  Shop ',
						company: null,
						domain: 'WWW.Shop.Example.test',
						domainConfident: true,
					},
					{
						correlationId: '1',
						kind: 'BUSINESS',
						brand: 'Example Cafe',
						company: ' Example  Foods ',
						domain: 'https://cafe.example.test/',
						domainConfident: true,
					},
					{
						correlationId: '2',
						kind: 'PERSON',
						brand: 'Example Person',
						company: 'Example Person',
						domain: 'person.example.test',
						domainConfident: true,
					},
					{
						correlationId: '3',
						kind: 'PAYMENT_SERVICE',
						brand: 'Example Pay',
						company: 'Example Bank',
						domain: 'pay.example.test',
						domainConfident: false,
					},
				]),
			);
			await expect(
				provider.identifyMerchants([merchant('a'), merchant('b'), merchant('c'), merchant('d')], ACCOUNT_ID),
			).resolves.toEqual([
				{
					correlationId: 'a',
					kind: 'BUSINESS',
					brand: 'Example Shop',
					company: 'Example Shop',
					domain: 'shop.example.test',
					domainConfident: true,
				},
				{
					correlationId: 'b',
					kind: 'BUSINESS',
					brand: 'Example Cafe',
					company: 'Example Foods',
					domain: null,
					domainConfident: false,
				},
				{correlationId: 'c', kind: 'PERSON', brand: null, company: null, domain: null, domainConfident: false},
				{
					correlationId: 'd',
					kind: 'PAYMENT_SERVICE',
					brand: 'Example Pay',
					company: 'Example Pay',
					domain: 'pay.example.test',
					domainConfident: false,
				},
			]);
			const request = create.mock.calls[0][0];
			expect(request).toMatchObject({model: 'claude-opus-5-5', output_config: {effort: 'medium'}});
			expect(request.system).toBe(merchantContract.instructions);
			expect(request.output_config.format.schema).toEqual(merchantContract.schema);
			expect(request).not.toHaveProperty('tools');
			expect(JSON.parse(request.messages[0].content)).toEqual({
				merchants: ['0', '1', '2', '3'].map((correlationId) => ({...merchant(), correlationId})),
			});
		});

		it('sends the name and place of a payment in a foreign currency without its amount, rate or fees', async () => {
			const {provider, create} = claudeProvider();
			create.mockResolvedValue(
				merchantResponse([
					{
						correlationId: '0',
						kind: 'BUSINESS',
						brand: 'Example Shop',
						company: null,
						domain: 'shop.example.test',
						domainConfident: true,
					},
				]),
			);
			const payment = toBankTransactionCategorizationInput(
				createBankTransaction({
					counterpartyName: 'Example Shop JPY 750 1EUR=160,25 JPY',
					description:
						'BEA, Google Pay Example Shop,PAS999 NR:TEST12345, 04.09.26/19:00 Sampletown, Land: JPN JPY 750 1EUR=160,25 JPY KOSTEN EUR0,15',
				}),
			);

			await provider.identifyMerchants(
				[
					{
						...merchant(),
						name: toMerchantIdentificationName(payment)!,
						location: toCategorizationSearch(payment)!.merchantLocation,
					},
				],
				ACCOUNT_ID,
			);

			expect(JSON.parse(create.mock.calls[0][0].messages[0].content).merchants).toEqual([
				{...merchant('0'), name: 'Example Shop', location: 'Sampletown Japan'},
			]);
		});

		it.each([
			['the credit balance is too low', apiError(400, 'invalid_request_error', CREDIT_BALANCE_TOO_LOW)],
			['the API is rate limited', {status: 429}],
			['the API refuses the key', {status: 401}],
			['the connection never opens', new Anthropic.APIConnectionError({message: 'synthetic'})],
		])('leaves merchants pending when %s', async (_case, error) => {
			const {provider, create} = claudeProvider();
			create.mockRejectedValue(error);
			await expect(provider.identifyMerchants([merchant()], ACCOUNT_ID)).rejects.toBeInstanceOf(
				BankTransactionCategorizationUnavailableError,
			);
		});

		it.each([
			['the request is invalid', apiError(400, 'invalid_request_error', 'synthetic invalid field')],
			['the API fails after accepting the request', {status: 500}],
			['the request times out', new Anthropic.APIConnectionTimeoutError({message: 'synthetic'})],
		])('counts an attempt when %s', async (_case, error) => {
			const {provider, create} = claudeProvider();
			create.mockRejectedValue(error);
			const failure = await provider
				.identifyMerchants([merchant()], ACCOUNT_ID)
				.catch((caught: unknown) => caught);
			expect(failure).toBeInstanceOf(BankTransactionCategorizationProviderError);
			expect(failure).not.toBeInstanceOf(BankTransactionCategorizationUnavailableError);
		});

		it('counts an attempt when the model answers for an unknown merchant', async () => {
			const {provider, create} = claudeProvider();
			create.mockResolvedValue(
				merchantResponse([
					{
						correlationId: '9',
						kind: 'UNCLEAR',
						brand: null,
						company: null,
						domain: null,
						domainConfident: false,
					},
				]),
			);
			await expect(provider.identifyMerchants([merchant()], ACCOUNT_ID)).rejects.toMatchObject({
				name: 'BankTransactionCategorizationProviderError',
			});
		});
	});

	describe('merchant site check', () => {
		const check = (correlationId = 'merchant-1') => ({
			correlationId,
			name: 'Example Mill',
			brand: 'Example Mill',
			domain: 'mill.example.test',
			place: 'Example City',
			site: {names: ['Example Mill Steelworks'], description: 'Rolled steel for industry', language: 'en'},
		});
		const siteResponse = (results: unknown[]) => ({
			stop_reason: 'end_turn',
			content: [{type: 'text', text: JSON.stringify({results})}],
			usage: {server_tool_use: {web_search_requests: 0}},
		});

		it('sends only the payee, the guessed brand and domain, the place and the site’s own words, on the identification model and effort', async () => {
			const {provider, create} = claudeProvider({
				MERCHANT_IDENTIFICATION_MODEL: 'claude-opus-5-5',
				MERCHANT_IDENTIFICATION_EFFORT: 'medium',
			});
			create.mockResolvedValue(
				siteResponse([
					{correlationId: '1', verdict: 'SAME'},
					{correlationId: '0', verdict: 'DIFFERENT'},
				]),
			);
			const stored = {...check('a'), amount: '-12.40', bookingDate: '2026-10-01'};

			await expect(provider.checkMerchantSites([stored, check('b')], ACCOUNT_ID)).resolves.toEqual([
				{correlationId: 'b', verdict: 'SAME'},
				{correlationId: 'a', verdict: 'DIFFERENT'},
			]);

			const request = create.mock.calls[0][0];
			expect(request).toMatchObject({model: 'claude-opus-5-5', output_config: {effort: 'medium'}});
			expect(request.system).toBe(siteContract.instructions);
			expect(request.output_config.format.schema).toEqual(siteContract.schema);
			expect(request).not.toHaveProperty('tools');
			expect(JSON.parse(request.messages[0].content)).toEqual({merchants: [check('0'), check('1')]});
		});

		it.each([
			['an answer outside the three', [{correlationId: '0', verdict: 'SHOW'}]],
			['an extra field', [{correlationId: '0', verdict: 'SAME', brand: 'Other'}]],
			['an unknown merchant', [{correlationId: '7', verdict: 'SAME'}]],
			['no answer for a merchant', []],
		])('counts an attempt when the model returns %s', async (_case, results) => {
			const {provider, create} = claudeProvider();
			create.mockResolvedValue(siteResponse(results));
			const failure = await provider.checkMerchantSites([check()], ACCOUNT_ID).catch((caught: unknown) => caught);
			expect(failure).toBeInstanceOf(BankTransactionCategorizationProviderError);
			expect(failure).not.toBeInstanceOf(BankTransactionCategorizationUnavailableError);
		});

		it('leaves merchants waiting when the API refuses the call', async () => {
			const {provider, create} = claudeProvider();
			create.mockRejectedValue({status: 429});
			await expect(provider.checkMerchantSites([check()], ACCOUNT_ID)).rejects.toBeInstanceOf(
				BankTransactionCategorizationUnavailableError,
			);
		});
	});
});
