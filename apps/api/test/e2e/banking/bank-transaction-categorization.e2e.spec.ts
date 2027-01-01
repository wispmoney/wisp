import {type MessageCreateParamsNonStreaming, Messages} from '@anthropic-ai/sdk/resources/messages';
import {BANK_TRANSACTION_CATEGORY_DEFINITIONS} from '@wisp/contracts';
import type {QueryDeepPartialEntity} from 'typeorm';

import type {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION} from '@modules/banking/categorization/bank-transaction-categorization.constants';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';

import {enableAiCategorizationE2e, enableAiCategorizationWebSearchE2e} from '../../setup/e2e.setup';
import {categorizeJob, withoutSending} from '../../utils/ai-categorization';
import {connectBank, finishedSyncs, mockBankProvider, synchronizeQueued} from '../../utils/bank-provider';
import {bankRow, named} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {MODEL_ANSWER, mockModelAnswers} from '../../utils/categorization-model';
import {followUps} from '../../utils/follow-ups';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {categoryState, storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableAiCategorizationWebSearchE2e();

const SEARCHED_SHOP = named('Synthetic ambiguous merchant');
const SEARCH_TRACE = {
	queries: ['Synthetic ambiguous merchant'],
	sourceDomains: ['example.test'],
	evidenceType: 'PURCHASE_CONTEXT' as const,
};
const cardPurchase = {transactionType: 'CARD_PAYMENT', bankTransactionDescription: 'Card purchase'} as const;
const ON_SECOND = {bookingDate: '2026-09-02', amount: '-12.00'} as const;
const SYNCED_PURCHASE = {
	transactionDate: '2026-08-31',
	bookingDate: '2026-09-01',
	valueDate: '2026-09-01',
	amount: '47.25',
	currency: 'EUR',
	creditDebitIndicator: 'DBIT',
	status: 'BOOK',
} as const;
const chosenRail = {
	...bankRow('2026-09-04', '-20.00', {category: 'TRANSPORTATION', categorySource: 'MANUAL'}),
	...cardPurchase,
	description: 'BEA, Betaalpas BCK*Synthetic Rail 201,PAS001 NR:SY0001, 04.09.26/08:00 SYNTHTOWN',
};
const answeredRail = {
	...bankRow('2026-09-05', '-15.00', {category: 'EATING_OUT'}),
	...cardPurchase,
	description: 'BEA, Google Pay Synthetic Rail 305,PAS001 NR:SY0002, 05.09.26/17:30 SYNTHTOWN',
};
const waitingRail = {
	...cardPurchase,
	bookingDate: '2026-09-06',
	amount: '-15.00',
	description: 'BEA, Google Pay Synthetic Rail 412,PAS002 NR:SY0004, 06.09.26/17:30 SYNTHTOWN',
};
// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a worker sets the time of its claim.
const claimedMinutesAgo = (minutes: number) => ({categoryUpdatedAt: new Date(Date.now() - minutes * 60_000)});

describe('Bank transaction categorization', () => {
	jest.setTimeout(30_000);

	const model = mockModelAnswers();

	beforeEach(() => model.answerWith());

	afterAll(() => jest.restoreAllMocks());

	it('categorizes a synced row in one call with its full input, through the real queue, worker and database', async () => {
		const provider = await mockBankProvider();
		const {agent, connection, bankAccount} = await connectBank(provider);
		await synchronizeQueued(provider, connection.id, [
			{
				...SYNCED_PURCHASE,
				providerTransactionId: 'example-book-purchase',
				description: 'Lantern Books',
				counterpartyName: 'Lantern Books',
				merchantCategoryCode: '5814',
				bankTransactionCode: 'PMNT',
				bankTransactionSubCode: 'CARD',
				bankTransactionDescription: 'Card purchase',
				remittanceInformation: 'Fiction and non-fiction',
			},
		]);
		await finishedSyncs(connection.id);
		const {id} = await bankingRepositories().transactionRows.findOneByOrFail({bankAccountId: bankAccount.id});

		const response = await waitFor(
			() => agent.get(`/bank-transactions/${id}`).expect(200),
			({body}) => body.categoryStatus === 'COMPLETED',
		);

		expect(response.body).toMatchObject({
			id,
			category: 'EATING_OUT',
			categoryStatus: 'COMPLETED',
			categorySource: 'AI',
			categoryConfidence: '0.875',
		});
		expect(model.categorize).toHaveBeenCalledTimes(1);
		const [[inputs, categories, options]] = model.categorize.mock.calls;
		expect(inputs[0]).toMatchObject({
			correlationId: id,
			amount: '-47.25000000',
			currency: 'EUR',
			direction: 'EXPENSE',
			description: 'Lantern Books',
			counterpartyName: 'Lantern Books',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			merchantCategoryCode: '5814',
			remittanceInformation: 'Fiction and non-fiction',
		});
		expect(categories).toEqual(BANK_TRANSACTION_CATEGORY_DEFINITIONS);
		expect(categories.map(({value, label}) => `${value}: ${label}`)).toEqual([
			'HOUSING_AND_UTILITIES: Housing and utilities',
			'HOME_IMPROVEMENT: Home improvement',
			'GROCERIES: Groceries',
			'EATING_OUT: Eating out',
			'TRANSPORTATION: Transportation',
			'SHOPPING: Shopping',
			'HEALTH: Health and fitness',
			'PERSONAL_CARE: Personal care',
			'ENTERTAINMENT: Entertainment',
			'TRAVEL: Travel',
			'SERVICES: Services',
			'EDUCATION: Education',
			'INSURANCE: Insurance',
			'LOANS_AND_DEBT: Loans and debt',
			'FEES: Fees',
			'TAXES_AND_GOVERNMENT: Taxes and government',
			'GIFTS_AND_DONATIONS: Gifts and donations',
			'CASH_WITHDRAWAL: Cash withdrawal',
			'INCOME: Income',
			'REFUND: Refund',
			'TRANSFER_IN: Transfer in',
			'TRANSFER_OUT: Transfer out',
			'NEEDS_REVIEW: Needs review',
		]);
		expect(categories).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					value: 'GROCERIES',
					description: expect.stringContaining('food delivery orders belong in Eating out'),
				}),
				expect.objectContaining({
					value: 'LOANS_AND_DEBT',
					description: expect.stringContaining('a mortgage belongs in Housing and utilities'),
				}),
			]),
		);
		expect(options).toEqual({
			accountId: expect.any(String),
			searchQuery: 'Lantern Books',
			followUpAllowed: expect.any(Function),
		});
		expect(await storedRow(id)).toMatchObject({
			category: 'EATING_OUT',
			categoryStatus: 'COMPLETED',
			categorySource: 'AI',
			categoryConfidence: '0.875',
			categoryProvider: 'claude-api',
			categoryModel: 'test-model',
			categoryPromptVersion: BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION,
			categorySearchTrace: null,
		});
	});

	it("reads a bank's own numeric code as the payment type it stands for at that bank", async () => {
		const provider = await mockBankProvider();
		const {connection} = await connectBank(provider);

		await synchronizeQueued(provider, connection.id, [
			{
				...SYNCED_PURCHASE,
				providerTransactionId: 'example-numeric-code',
				description: 'Example Shop',
				bankTransactionCode: '426',
			},
		]);

		await waitFor(
			async () => model.categorize.mock.calls.length,
			(calls) => calls === 1,
		);
		expect([...model.inputs().values()]).toEqual([
			expect.objectContaining({bankTransactionCode: '426', transactionType: 'CARD_PAYMENT'}),
		]);
	});

	it('changes no other row when a correction is saved without selecting it, and sends the choice with the next row', async () => {
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {chosen: chosenRail, sibling: answeredRail, next: waitingRail}),
		);
		const before = categoryState(await storedRow(ids.sibling));

		await agent.patch(`/bank-transactions/${ids.chosen}/category`).send({category: 'TRAVEL'}).expect(200);

		expect(categoryState(await storedRow(ids.sibling))).toEqual(before);
		expect(model.categorize).not.toHaveBeenCalled();
		await runJob(categorizeJob([ids.next]));
		expect(await storedRow(ids.next)).toMatchObject({
			category: 'EATING_OUT',
			categorySource: 'AI',
			categoryProvider: 'claude-api',
		});
		expect(model.categorize).toHaveBeenCalledTimes(1);
		expect(model.inputs().get(ids.next)?.previousManualCategories).toEqual([
			{
				category: 'TRAVEL',
				count: 1,
				recentExamples: [
					{
						amount: '-20.00',
						currency: 'EUR',
						date: '2026-09-04',
						text: expect.stringContaining('Synthetic Rail'),
					},
				],
			},
		]);
	});

	it('applies a previewed manual correction only to the rows the owner selected', async () => {
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() => storeNamedRows(agent, {chosen: chosenRail, sibling: answeredRail}));
		const other = await createOwner();
		const {ids: otherIds} = await storeNamedRows(other.agent, {sibling: answeredRail});
		const preview = await agent
			.get(`/bank-transactions/${ids.chosen}/category-impact`)
			.query({category: 'TRAVEL'})
			.expect(200);
		expect(preview.body).toMatchObject({action: 'APPLY', category: 'TRAVEL', total: 1});
		expect(preview.body.transactions).toEqual([
			expect.objectContaining({id: ids.sibling, category: 'EATING_OUT', categorySource: 'AI'}),
		]);

		await agent
			.patch(`/bank-transactions/${ids.chosen}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.sibling)})
			.expect(200);

		const sibling = await storedRow(ids.sibling);
		expect(sibling).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY', categoryStatus: 'COMPLETED'});
		expect(sibling.categoryAppliedInputHash).toBe(sibling.categoryInputHash);
		expect(await storedRow(otherIds.sibling)).toMatchObject({category: 'EATING_OUT', categorySource: 'AI'});
		expect(model.categorize).not.toHaveBeenCalled();
	});

	it('sends history-filled rows back to the model when no reusable manual choice is left', async () => {
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				chosen: chosenRail,
				sibling: {...answeredRail, category: 'TRANSPORTATION', categorySource: 'HISTORY'},
			}),
		);
		const preview = await agent
			.get(`/bank-transactions/${ids.chosen}/category-impact`)
			.query({category: 'NEEDS_REVIEW'})
			.expect(200);
		expect(preview.body).toMatchObject({action: 'RECHECK', category: null, total: 1});
		expect(preview.body.transactions).toEqual([
			expect.objectContaining({id: ids.sibling, category: 'TRANSPORTATION'}),
		]);
		expect(model.categorize).not.toHaveBeenCalled();

		await agent
			.patch(`/bank-transactions/${ids.chosen}/category`)
			.send({category: 'NEEDS_REVIEW', followUps: followUps(null, ids.sibling)})
			.expect(200);

		const sibling = await waitFor(
			() => storedRow(ids.sibling),
			(row) => row.categoryStatus === 'COMPLETED' && row.categorySource === 'AI',
		);
		expect(sibling.category).toBe('EATING_OUT');
		expect(model.categorize).toHaveBeenCalledTimes(1);
		expect([...model.inputs().keys()]).toEqual([ids.sibling]);
	});

	it('searches, in the same call, for a merchant the model needs to look up', async () => {
		model.answerWith({category: 'SHOPPING', confidence: 0.812, searchTrace: SEARCH_TRACE});
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			shop: {...cardPurchase, ...SEARCHED_SHOP, bookingDate: '2026-09-03', amount: '-23.00'},
		});

		const response = await waitFor(
			() => agent.get(`/bank-transactions/${ids.shop}`).expect(200),
			({body}) => body.categoryStatus === 'COMPLETED',
		);

		expect(response.body).toMatchObject({
			id: ids.shop,
			category: 'SHOPPING',
			categorySource: 'AI',
			categoryConfidence: '0.812',
		});
		expect(model.categorize).toHaveBeenCalledTimes(1);
		const [[inputs, , options]] = model.categorize.mock.calls;
		expect(inputs).toEqual([
			expect.objectContaining({correlationId: ids.shop, amount: '-23.00000000', ...SEARCHED_SHOP}),
		]);
		expect(options).toEqual({
			accountId: expect.any(String),
			searchQuery: 'Synthetic ambiguous merchant',
			followUpAllowed: expect.any(Function),
		});
		expect(await storedRow(ids.shop)).toMatchObject({
			category: 'SHOPPING',
			categorySource: 'AI',
			categoryPromptVersion: BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION,
			categorySearchTrace: SEARCH_TRACE,
		});
	});

	it("sends each merchant's rows in one call that may search for its name, and rows without a name in one that may not", async () => {
		model.categorize.mockImplementation(async (inputs, _categories, options) =>
			inputs.map(({correlationId}) => ({
				...MODEL_ANSWER,
				correlationId,
				...(options.searchQuery === 'Example Cafe' ? {searchTrace: SEARCH_TRACE} : {category: 'SHOPPING'}),
			})),
		);
		const {id: accountId, agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				lunch: {...ON_SECOND, ...named('Example Cafe')},
				shop: {...ON_SECOND, ...named('Example Shop')},
				dinner: {...ON_SECOND, ...named('Example Cafe')},
				unnamed: ON_SECOND,
			}),
		);

		await runJob(categorizeJob([ids.lunch, ids.shop, ids.dinner, ids.unnamed]));

		const mayLookUp = (searchQuery: string) => ({accountId, searchQuery, followUpAllowed: expect.any(Function)});
		expect(
			model.categorize.mock.calls.map(([inputs, , options]) => ({
				rows: inputs.map(({correlationId}) => correlationId),
				options,
			})),
		).toEqual([
			{rows: [ids.lunch, ids.dinner], options: mayLookUp('Example Cafe')},
			{rows: [ids.shop], options: mayLookUp('Example Shop')},
			{rows: [ids.unnamed], options: {accountId}},
		]);
		const completed = {categoryPromptVersion: BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION};
		for (const id of [ids.lunch, ids.dinner])
			expect(await storedRow(id)).toMatchObject({
				...completed,
				category: 'EATING_OUT',
				categorySearchTrace: SEARCH_TRACE,
			});
		for (const id of [ids.shop, ids.unnamed])
			expect(await storedRow(id)).toMatchObject({
				...completed,
				category: 'SHOPPING',
				categorySearchTrace: null,
			});
	});

	it('claims only rows waiting for the model, including a claim another worker abandoned', async () => {
		const {agent} = await createOwner();
		const row = (name: string, categoryStatus: 'PENDING' | 'FAILED' | 'PROCESSING') => ({
			...named(name),
			amount: '-4.20',
			bookingDate: '2026-09-01',
			categoryStatus,
		});
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				pending: row('Example Claim Pending', 'PENDING'),
				failed: row('Example Claim Failed', 'FAILED'),
				abandoned: row('Example Claim Abandoned', 'PROCESSING'),
				working: row('Example Claim Working', 'PROCESSING'),
				manual: bankRow('2026-09-01', '-4.20', {
					...named('Example Claim Manual'),
					categorySource: 'MANUAL',
				}),
				completed: bankRow('2026-09-01', '-4.20', {
					...named('Example Claim Completed'),
					category: 'TRAVEL',
				}),
				exchange: row('Example Claim Exchange', 'PENDING'),
				ownTransfer: row('Example Claim Own Transfer', 'PENDING'),
			}),
		);
		const {transactionRows} = bankingRepositories();
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": labelling a row ends its wait, so a job that took it before is stored directly.
		await transactionRows.update(ids.exchange, {
			financialEventType: 'CURRENCY_EXCHANGE',
			financialEventSource: 'RULE',
		});
		await transactionRows.update(ids.ownTransfer, {ownTransferEvidence: 'NAME'});
		const unsent = async () => [await storedRow(ids.exchange), await storedRow(ids.ownTransfer)];
		const unsentBefore = await unsent();
		await transactionRows.update(ids.abandoned, claimedMinutesAgo(16));
		await transactionRows.update(ids.working, claimedMinutesAgo(1));

		await runJob(categorizeJob(Object.values(ids)));

		expect([...model.inputs().keys()]).toEqual([ids.pending, ids.failed, ids.abandoned]);
		const categorized = {category: 'EATING_OUT', categoryStatus: 'COMPLETED', categorySource: 'AI'};
		for (const id of [ids.pending, ids.failed, ids.abandoned])
			expect(await storedRow(id)).toMatchObject(categorized);
		expect(await storedRow(ids.working)).toMatchObject({category: null, categoryStatus: 'PROCESSING'});
		expect(await storedRow(ids.manual)).toMatchObject({category: 'SHOPPING', categorySource: 'MANUAL'});
		expect(await storedRow(ids.completed)).toMatchObject({category: 'TRAVEL', categorySource: 'AI'});
		expect(await unsent()).toEqual(unsentBefore);
	});

	it.each<{change: string; values: QueryDeepPartialEntity<BankTransaction>}>([
		{change: 'new input', values: {categoryInputHash: 'newer-input'}},
		{
			change: 'a currency exchange label',
			values: {financialEventType: 'CURRENCY_EXCHANGE', financialEventSource: 'RULE'},
		},
	])('leaves a row alone that gets $change while a job prepares it', async ({values}) => {
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {shop: {...cardPurchase, ...named('Example Shop'), ...ON_SECOND}}),
		);
		const {transactionRows} = bankingRepositories();
		await transactionRows.update(ids.shop, {categoryInputHash: 'older-input'});
		const update = transactionRows.update.bind(transactionRows);
		const refresh = jest.spyOn(transactionRows, 'update').mockImplementationOnce(async (criteria, refreshed) => {
			await update(ids.shop, values);
			return update(criteria, refreshed);
		});

		await runJob(categorizeJob([ids.shop]));

		expect(refresh).toHaveBeenCalledTimes(1);
		refresh.mockRestore();
		expect(model.categorize).not.toHaveBeenCalled();
		expect(await storedRow(ids.shop)).toMatchObject({
			categoryInputHash: 'older-input',
			...values,
			category: null,
			categoryStatus: 'PENDING',
		});
	});

	it('refuses an answer for text the bank changed during the call, and asks with the new text once that claim runs out', async () => {
		const provider = await mockBankProvider();
		const {connection, bankAccount} = await connectBank(provider);
		const {transactionRows} = bankingRepositories();
		// apps/api/docs/totals-and-reports.md, "Totals and financial events": only text with an exchange marker replaces a row the worker holds.
		const sync = (description: string) =>
			synchronizeQueued(provider, connection.id, [
				{...SYNCED_PURCHASE, providerTransactionId: 'example-changing-purchase', description},
			]);
		await withoutSending(() => sync('Example Shop'));
		const {id} = await transactionRows.findOneByOrFail({bankAccountId: bankAccount.id});
		model.categorize.mockImplementationOnce(async ([{correlationId}]) => {
			await sync('Exchanged to USD');
			return [{...MODEL_ANSWER, correlationId, category: 'HEALTH'}];
		});

		await runJob(categorizeJob([id]));

		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		expect(await storedRow(id)).toMatchObject({
			description: 'Exchanged to USD',
			category: null,
			categorySource: null,
			categoryStatus: 'PROCESSING',
		});

		await transactionRows.update(id, claimedMinutesAgo(16));
		await runJob(categorizeJob([id]));

		expect(await storedRow(id)).toMatchObject({category: 'EATING_OUT', categoryStatus: 'COMPLETED'});
		expect(model.categorize.mock.calls.map(([[{description}]]) => description)).toEqual([
			'Example Shop',
			'Exchanged to USD',
		]);
	});

	it('leaves a row failed, without a category, when the provider fails', async () => {
		model.categorize.mockRejectedValue(
			new BankTransactionCategorizationProviderError('synthetic provider failure', false),
		);
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			shop: {...cardPurchase, ...named('Example Shop'), bookingDate: '2026-09-02', amount: '-12.00'},
		});

		const response = await waitFor(
			() => agent.get(`/bank-transactions/${ids.shop}`).expect(200),
			({body}) => body.categoryStatus === 'FAILED',
		);

		expect(response.body).toMatchObject({category: null, categoryStatus: 'FAILED', categorySource: null});
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		expect(model.categorize).toHaveBeenCalledTimes(1);
		expect((await storedRow(ids.shop)).categoryLastError).toBe('Transaction categorization failed.');
	});

	it('returns the categories the model suggests for a row it leaves in review, until the owner picks one', async () => {
		const suggestions = ['SHOPPING', 'GIFTS_AND_DONATIONS'] as const;
		model.answerWith({category: 'NEEDS_REVIEW', confidence: 0.4, suggestions: [...suggestions]});
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			gift: {...cardPurchase, ...named('Example Gift Shop'), bookingDate: '2026-09-02', amount: '-12.00'},
		});

		const inReview = await waitFor(
			() => agent.get(`/bank-transactions/${ids.gift}`).expect(200),
			({body}) => body.categoryStatus === 'COMPLETED',
		);
		expect(inReview.body).toMatchObject({
			category: 'NEEDS_REVIEW',
			categorySource: 'AI',
			categorySuggestions: suggestions,
		});
		const listed = await agent
			.get('/bank-transactions')
			.query({filter: {search: 'Example Gift Shop'}})
			.expect(200);
		expect(listed.body.transactions).toEqual([
			expect.objectContaining({id: ids.gift, categorySuggestions: suggestions}),
		]);

		const picked = await agent
			.patch(`/bank-transactions/${ids.gift}/category`)
			.send({category: 'GIFTS_AND_DONATIONS'})
			.expect(200);
		expect(picked.body).toMatchObject({
			category: 'GIFTS_AND_DONATIONS',
			categorySource: 'MANUAL',
			categorySuggestions: [],
		});
	});

	it('looks up a merchant the first answer asks for on the search API with only its query, then categorizes again with the results and stores the trace', async () => {
		const [query] = SEARCH_TRACE.queries;
		const answer = (lookUpMerchant: boolean, category: string, evidenceType: string) => ({
			stop_reason: 'tool_use',
			usage: {server_tool_use: {web_search_requests: 0}},
			content: [
				{
					type: 'tool_use',
					id: 'toolu_synthetic',
					name: 'StructuredOutput',
					input: {
						lookUpMerchant,
						classifications: [
							{correlationId: '0', category, confidence: 0.9, evidenceType, suggestions: []},
						],
					},
				},
			],
		});
		model.categorize.mockRestore();
		const create = jest
			.spyOn(Messages.prototype, 'create')
			.mockResolvedValueOnce(answer(true, 'NEEDS_REVIEW', 'INSUFFICIENT') as never)
			.mockResolvedValueOnce(answer(false, 'SHOPPING', 'PURCHASE_CONTEXT') as never);
		const results = [
			{title: 'Synthetic gadgets', hostname: 'example.test', snippet: 'A synthetic shop selling gadgets.'},
		];
		const search = jest.spyOn(BraveWebSearchClient.prototype, 'search').mockResolvedValue(results);
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			shop: {...cardPurchase, ...SEARCHED_SHOP, bookingDate: '2026-09-03', amount: '-23.00'},
		});

		const categorized = await waitFor(
			() => storedRow(ids.shop),
			(row) => row.categoryStatus === 'COMPLETED',
		);

		expect(search.mock.calls).toEqual([[query, 'NL']]);
		expect(create).toHaveBeenCalledTimes(2);
		const requests = create.mock.calls.map(([request]) => request as MessageCreateParamsNonStreaming);
		for (const {tools} of requests) expect(tools).toEqual([expect.objectContaining({name: 'StructuredOutput'})]);
		const [first, second] = requests.map(({messages}) => JSON.parse(messages[0].content as string));
		expect(first).not.toHaveProperty('merchantSearch');
		expect(second).not.toHaveProperty('searchQuery');
		expect(second.merchantSearch).toEqual({query, results});
		expect(categorized).toMatchObject({
			category: 'SHOPPING',
			categoryConfidence: '0.900',
			categorySource: 'AI',
			categoryProvider: 'claude-api',
			categoryPromptVersion: BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION,
			categorySearchTrace: SEARCH_TRACE,
			categoryLastError: null,
		});
	});
});
