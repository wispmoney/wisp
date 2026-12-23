import type {Message, MessageCreateParamsNonStreaming} from '@anthropic-ai/sdk/resources/messages';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {AiCallKind} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {
	CHECK_MERCHANT_SITES_JOB,
	MERCHANT_LOGO_QUEUE,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {LayoutMapper} from '@modules/file-import/saved-layouts/mapper/layout-mapper';
import {LayoutAnswer} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';

import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableAiCategorizationWebSearchE2e,
	enableFileImportMapperE2e,
	enableMerchantLogosE2e,
	getApp,
	useAiCategorizationModelE2e,
} from '../../setup/e2e.setup';
import {categorizeJob, withoutSending} from '../../utils/ai-categorization';
import {named} from '../../utils/bank-rows';
import {importFile} from '../../utils/import-utils';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableAiCategorizationWebSearchE2e();
useAiCategorizationModelE2e('claude-haiku-5-5');
enableMerchantLogosE2e();
enableFileImportMapperE2e();

const USAGE = {
	input_tokens: 1200,
	cache_read_input_tokens: 3000,
	cache_creation_input_tokens: 500,
	output_tokens: 400,
	server_tool_use: {web_search_requests: 0},
};
/** Anthropic: USAGE at Haiku 5.5's list price is 1200 × 0.10 + 3000 × 0.01 + 500 × 0.125 + 400 × 0.50 USD per million tokens. */
const HAIKU_COST = '0.000412500';
/** Anthropic: USAGE at Sonnet 5.6's list price is 1200 × 2 + 3000 × 0.10 + 500 × 2.50 + 400 × 10 USD per million tokens. */
const SONNET_COST = '0.007950000';
const HAIKU_ROW = {
	model: 'claude-haiku-5-5',
	inputTokens: 1200,
	cacheReadTokens: 3000,
	cacheWriteTokens: 500,
	outputTokens: 400,
	costUsd: HAIKU_COST,
};
const SONNET_ROW = {...HAIKU_ROW, model: 'claude-sonnet-5-6', costUsd: SONNET_COST};
const SEARCH_RESULTS = [{title: 'Example Gadgets', hostname: 'example.test', snippet: 'A synthetic gadget shop.'}];
const LAYOUT_ANSWER: LayoutAnswer = {
	bankName: null,
	dateFormat: 'DD/MM/YYYY',
	bookingDate: 0,
	valueDate: null,
	transactionDate: null,
	pending: null,
	amount: {kind: 'signed', column: 3},
	decimalMark: '.',
	thousandsSeparator: ',',
	currency: null,
	balance: {column: 4, when: 'after'},
	counterpartyName: null,
	counterpartyAccount: null,
	description: [1],
	account: null,
};

const MERCHANT_TEXT = ['Example Bookshop', 'Example Bakery', 'Example Gadgets', 'Example Florist', 'Example Cafe'];

let lookUpMerchant = false;

const create = jest.fn(async (request: MessageCreateParamsNonStreaming) => {
	const input = JSON.parse(request.messages[0].content as string);
	if (request.tools) {
		const classifications = (input.transactions as {correlationId: string}[]).map(({correlationId}) => ({
			correlationId,
			category: 'SHOPPING',
			confidence: 0.9,
			evidenceType: input.merchantSearch ? 'PURCHASE_CONTEXT' : 'MCC',
			suggestions: [],
		}));
		return {
			stop_reason: 'tool_use',
			usage: USAGE,
			content: [
				{
					type: 'tool_use',
					id: 'toolu_example',
					name: 'StructuredOutput',
					input: {lookUpMerchant: lookUpMerchant && !input.merchantSearch, classifications},
				},
			],
		};
	}
	const asked = input.merchants as {correlationId: string; site?: object}[];
	if (asked[0].site) {
		const results = asked.map(({correlationId}) => ({correlationId, verdict: 'UNCLEAR'}));
		return {stop_reason: 'end_turn', usage: USAGE, content: [{type: 'text', text: JSON.stringify({results})}]};
	}
	const merchants = asked.map(({correlationId}) => ({
		correlationId,
		kind: 'UNCLEAR',
		brand: null,
		company: null,
		domain: null,
		domainConfident: false,
	}));
	return {stop_reason: 'end_turn', usage: USAGE, content: [{type: 'text', text: JSON.stringify({merchants})}]};
});
const mapperCreate = jest.fn(async () => ({
	stop_reason: 'end_turn',
	usage: USAGE,
	content: [{type: 'text', text: JSON.stringify(LAYOUT_ANSWER)}],
}));

describe('AI usage records', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let records: Repository<AiUsageRecord>;

	beforeAll(() => {
		app = getApp();
		records = app.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		(app.get(ClaudeBankTransactionCategorizationProvider) as unknown as {client: unknown}).client = {
			messages: {create},
		};
		(app.get(LayoutMapper) as unknown as {client: unknown}).client = {messages: {create: mapperCreate}};
		jest.spyOn(BraveWebSearchClient.prototype, 'search').mockResolvedValue(SEARCH_RESULTS);
		jest.spyOn(app.get(LogoDevClient), 'findLogo').mockResolvedValue({status: 'none'});
		jest.spyOn(MerchantSiteFetcher.prototype, 'fetch').mockRejectedValue(new Error('Synthetic offline site'));
	});

	beforeEach(() => {
		lookUpMerchant = false;
		create.mockClear();
	});

	afterAll(() => jest.restoreAllMocks());

	async function storeUnsentRows(agent: TestAgent, names: readonly string[]): Promise<string[]> {
		const transactions = names.map((name) => ({
			...named(name),
			amount: '-12.00',
			bookingDate: '2026-03-02',
			transactionType: 'CARD_PAYMENT' as const,
		}));
		const {bankAccounts} = await withoutSending(
			() => storeBankData(agent, {accounts: [{transactions}]}),
			[BANK_TRANSACTION_CATEGORIZATION_QUEUE, MERCHANT_LOGO_QUEUE],
		);
		return bankAccounts[0].transactionIds;
	}

	function recordsOf(accountId: string, kind?: AiCallKind) {
		return records.find({where: {accountId, ...(kind && {kind})}, order: {createdAt: 'ASC'}});
	}

	function categorizeCalls() {
		return create.mock.calls.filter(([request]) => request.tools);
	}

	function expectNoMerchantText(rows: AiUsageRecord[]) {
		const stored = JSON.stringify(rows);
		for (const text of MERCHANT_TEXT) expect(stored).not.toContain(text);
	}

	it("records each call of an import's categorization, merchant identification and site check under the importing account, with the reply's counts and the list-price cost", async () => {
		const {id, agent} = await createOwner();
		const statement = camt053([
			{
				entries: [
					{amount: '18.00', indicator: 'DBIT', bookingDate: '2026-03-02', info: 'Example Bookshop'},
					{amount: '4.50', indicator: 'DBIT', bookingDate: '2026-03-03', info: 'Example Bakery'},
				],
			},
		]);
		await importFile(agent, Buffer.from(statement));

		const merchants = app.get<Repository<Merchant>>(getRepositoryToken(Merchant));
		await waitFor(
			() => merchants.findBy({accountId: id}),
			(rows) => rows.length > 0 && rows.every(({status}) => status !== 'PENDING'),
		);
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		const categorized = await waitFor(
			() => recordsOf(id, 'CATEGORIZE'),
			(rows) => rows.length === categorizeCalls().length && rows.length > 0,
		);
		expect(categorized).toEqual(categorizeCalls().map(() => expect.objectContaining({...HAIKU_ROW, searches: 0})));
		const identified = await recordsOf(id, 'MERCHANT_IDENTIFICATION');
		const identifyCalls = create.mock.calls.filter(([request]) => !request.tools);
		expect(identifyCalls.length).toBeGreaterThan(0);
		expect(identified).toEqual(identifyCalls.map(() => expect.objectContaining({...SONNET_ROW, searches: 0})));
		expect(await recordsOf(id)).toHaveLength(categorized.length + identified.length);

		const {id: logoId} = await app
			.get<Repository<MerchantLogo>>(getRepositoryToken(MerchantLogo))
			.save({domain: 'bookshop.example.test', status: 'READY', siteTextVersion: 'read'});
		await merchants.update(
			{accountId: id, key: 'example bookshop'},
			{status: 'IDENTIFIED', brand: 'Example Bookshop', domain: 'bookshop.example.test', logoId},
		);
		await runJob({queue: MERCHANT_LOGO_QUEUE, job: CHECK_MERCHANT_SITES_JOB, data: {accountId: id}});
		expect(await recordsOf(id, 'MERCHANT_SITE_CHECK')).toEqual([
			expect.objectContaining({...SONNET_ROW, searches: 0}),
		]);
		expectNoMerchantText(await recordsOf(id));
	});

	it("records a batch holding two accounts' rows as one call per account, each under its own account", async () => {
		const first = await createOwner();
		const second = await createOwner();
		const firstIds = await storeUnsentRows(first.agent, ['Example Flower Stall']);
		const secondIds = await storeUnsentRows(second.agent, ['Example Flower Stall']);

		await runJob(categorizeJob([...firstIds, ...secondIds]));

		const [firstRecords, secondRecords] = await Promise.all([recordsOf(first.id), recordsOf(second.id)]);
		expect(firstRecords).toEqual([expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0})]);
		expect(secondRecords).toEqual([expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0})]);
		const callsForTheseRows = categorizeCalls()
			.map(([request]) => JSON.parse(request.messages[0].content as string) as {transactions: unknown[]})
			.filter((input) => JSON.stringify(input).includes('Example Flower Stall'));
		expect(callsForTheseRows.map(({transactions}) => transactions.length)).toEqual([1, 1]);
	});

	it('records the second call after a merchant lookup as its own kind, with the search it read', async () => {
		lookUpMerchant = true;
		const {id, agent} = await createOwner();
		const [rowId] = await storeUnsentRows(agent, ['Example Gadgets']);

		await runJob(categorizeJob([rowId]));

		const rows = await recordsOf(id);
		expect(rows).toEqual([
			expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0}),
			expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE_AFTER_LOOKUP', searches: 1}),
		]);
		expect(await storedRow(rowId)).toMatchObject({categoryStatus: 'COMPLETED'});
		expectNoMerchantText(rows);
	});

	it("records a column-mapper proposal under the uploader's account", async () => {
		const {id, agent} = await createOwner();
		const file = Buffer.from(
			['Date,Description,Type,Amount,Balance', '02/03/2026,Example Cafe,DEB,-4.50,995.50', ''].join('\n'),
		);

		await agent.post('/bank-imports/layout-proposals').attach('files', file, 'statement.csv').expect(201);

		expect(mapperCreate).toHaveBeenCalledTimes(1);
		const rows = await recordsOf(id);
		expect(rows).toEqual([expect.objectContaining({...SONNET_ROW, kind: 'COLUMN_MAPPER', searches: 0})]);
		expectNoMerchantText(rows);
	});

	it('records the usage of a billed reply that failed, and nothing for a call the API refused', async () => {
		const {id, agent} = await createOwner();
		const [rowId] = await storeUnsentRows(agent, ['Example Florist']);
		const cutOff = {stop_reason: 'max_tokens', usage: USAGE, content: []} as unknown as Message;
		create.mockResolvedValueOnce(cutOff as never);

		await expect(runJob({...categorizeJob([rowId]), attempts: 1})).rejects.toThrow('ended failed');

		expect(await storedRow(rowId)).toMatchObject({categoryStatus: 'FAILED'});
		expect(await recordsOf(id)).toEqual([expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0})]);

		create.mockRejectedValueOnce(Object.assign(new Error('Synthetic overload'), {status: 529}));
		await expect(runJob({...categorizeJob([rowId]), attempts: 1})).rejects.toThrow('ended failed');
		expect(create).toHaveBeenCalledTimes(2);
		expect(await storedRow(rowId)).toMatchObject({categoryStatus: 'PENDING'});
		expect(await recordsOf(id)).toHaveLength(1);
	});

	it('categorizes a row whose usage record cannot be stored', async () => {
		const {id, agent} = await createOwner();
		const [rowId] = await storeUnsentRows(agent, ['Example Florist']);
		const insert = jest.spyOn(records, 'insert').mockRejectedValueOnce(new Error('Synthetic storage failure'));

		await runJob(categorizeJob([rowId]));

		expect(insert).toHaveBeenCalledTimes(1);
		insert.mockRestore();
		expect(await storedRow(rowId)).toMatchObject({category: 'SHOPPING', categoryStatus: 'COMPLETED'});
		expect(await recordsOf(id)).toEqual([]);
	});
});
