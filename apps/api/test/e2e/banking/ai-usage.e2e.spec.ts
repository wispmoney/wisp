import type {Message, MessageCreateParamsNonStreaming} from '@anthropic-ai/sdk/resources/messages';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {AiCallKind} from '@wisp/contracts';
import {Server} from 'node:net';
import {Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankTransactionCategorizationUnavailableError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import {CategorizationPipeline} from '@modules/banking/categorization/categorization-pipeline.service';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {LayoutMapper} from '@modules/file-import/mapper/layout-mapper';
import {LayoutAnswer} from '@modules/file-import/mapper/layout-mapper.contract';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableAiCategorizationWebSearchE2e,
	enableFileImportMapperE2e,
	enableMerchantLogosE2e,
	getApp,
	useAiCategorizationModelE2e,
} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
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
	const merchants = (input.merchants as {correlationId: string}[]).map(({correlationId}) => ({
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
	let transactions: Repository<BankTransaction>;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		records = app.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		transactions = app.get<Repository<BankTransaction>>(getRepositoryToken(BankTransaction));
		fixtures = new BankingFixtures(app);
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

	async function createOwner() {
		const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
		await accounts.update(fresh.id, {baseCurrency: 'EUR', baseCurrencyState: 'CONFIRMED'});
		return {owner: await accounts.findOneByOrFail({id: fresh.id}), agent: fresh.agent};
	}

	async function seedRows(owner: Account, names: readonly string[]): Promise<string[]> {
		const connection = await fixtures.createConnection(owner);
		const bankAccount = await fixtures.createBankAccount(connection);
		const rows = await fixtures.createTransactions(
			bankAccount,
			names.map((name) => ({
				transactionType: 'CARD_PAYMENT',
				amount: '-12.00',
				description: name,
				counterpartyName: name,
				categoryStatus: 'PENDING' as const,
			})),
		);
		return rows.map(({id}) => id);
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

	it("records each call of an import's categorization and merchant identification under the importing account, with the reply's counts and the list-price cost", async () => {
		const {owner, agent} = await createOwner();
		const statement = camt053([
			{
				entries: [
					{amount: '18.00', indicator: 'DBIT', bookingDate: '2026-03-02', info: 'Example Bookshop'},
					{amount: '4.50', indicator: 'DBIT', bookingDate: '2026-03-03', info: 'Example Bakery'},
				],
			},
		]);
		await agent.post('/bank-imports').attach('files', Buffer.from(statement), 'statement.xml').expect(201);

		const merchants = app.get<Repository<Merchant>>(getRepositoryToken(Merchant));
		await waitFor(
			() => merchants.findBy({accountId: owner.id}),
			(rows) => rows.length > 0 && rows.every(({status}) => status !== 'PENDING'),
		);
		const categorized = await waitFor(
			() => recordsOf(owner.id, 'CATEGORIZE'),
			(rows) => rows.length === categorizeCalls().length && rows.length > 0,
		);
		expect(categorized).toEqual(categorizeCalls().map(() => expect.objectContaining({...HAIKU_ROW, searches: 0})));
		const identified = await recordsOf(owner.id, 'MERCHANT_IDENTIFICATION');
		const identifyCalls = create.mock.calls.filter(([request]) => !request.tools);
		expect(identifyCalls.length).toBeGreaterThan(0);
		expect(identified).toEqual(identifyCalls.map(() => expect.objectContaining({...SONNET_ROW, searches: 0})));
		expect(await recordsOf(owner.id)).toHaveLength(categorized.length + identified.length);
		expectNoMerchantText(await recordsOf(owner.id));
	});

	it("records a batch holding two accounts' rows as one call per account, each under its own account", async () => {
		const first = await createOwner();
		const second = await createOwner();
		const firstIds = await seedRows(first.owner, ['Example Flower Stall']);
		const secondIds = await seedRows(second.owner, ['Example Flower Stall']);

		await app.get(CategorizationScheduler).enqueueForTransactions([...firstIds, ...secondIds]);

		const [firstRecords, secondRecords] = await waitFor(
			() => Promise.all([recordsOf(first.owner.id), recordsOf(second.owner.id)]),
			(both) => both.every((rows) => rows.length === 1),
		);
		expect(firstRecords).toEqual([expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0})]);
		expect(secondRecords).toEqual([expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0})]);
		const callsForTheseRows = categorizeCalls()
			.map(([request]) => JSON.parse(request.messages[0].content as string) as {transactions: unknown[]})
			.filter((input) => JSON.stringify(input).includes('Example Flower Stall'));
		expect(callsForTheseRows.map(({transactions}) => transactions.length)).toEqual([1, 1]);
	});

	it('records the second call after a merchant lookup as its own kind, with the search it read', async () => {
		lookUpMerchant = true;
		const {owner} = await createOwner();
		const [id] = await seedRows(owner, ['Example Gadgets']);

		await app.get(CategorizationScheduler).enqueueForTransactions([id]);

		const rows = await waitFor(
			() => recordsOf(owner.id),
			(found) => found.length === 2,
		);
		expect(rows).toEqual([
			expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0}),
			expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE_AFTER_LOOKUP', searches: 1}),
		]);
		expect(await transactions.findOneByOrFail({id})).toMatchObject({categoryStatus: 'COMPLETED'});
		expectNoMerchantText(rows);
	});

	it("records a column-mapper proposal under the uploader's account", async () => {
		const {owner, agent} = await createOwner();
		const file = Buffer.from(
			['Date,Description,Type,Amount,Balance', '02/03/2026,Example Cafe,DEB,-4.50,995.50', ''].join('\n'),
		);

		await agent.post('/bank-imports/layout-proposals').attach('files', file, 'statement.csv').expect(201);

		expect(mapperCreate).toHaveBeenCalledTimes(1);
		const rows = await recordsOf(owner.id);
		expect(rows).toEqual([expect.objectContaining({...SONNET_ROW, kind: 'COLUMN_MAPPER', searches: 0})]);
		expectNoMerchantText(rows);
	});

	it('records the usage of a billed reply that failed, and nothing for a call the API refused', async () => {
		const {owner} = await createOwner();
		const [id] = await seedRows(owner, ['Example Florist']);
		const pipeline = app.get(CategorizationPipeline);
		const cutOff = {stop_reason: 'max_tokens', usage: USAGE, content: []} as unknown as Message;
		create.mockResolvedValueOnce(cutOff as never);

		await expect(pipeline.processTransactionJob([id])).rejects.toThrow();

		expect(await transactions.findOneByOrFail({id})).toMatchObject({categoryStatus: 'FAILED'});
		expect(await recordsOf(owner.id)).toEqual([
			expect.objectContaining({...HAIKU_ROW, kind: 'CATEGORIZE', searches: 0}),
		]);

		create.mockRejectedValueOnce(Object.assign(new Error('Synthetic overload'), {status: 529}));
		await expect(pipeline.processTransactionJob([id])).rejects.toBeInstanceOf(
			BankTransactionCategorizationUnavailableError,
		);
		expect(await recordsOf(owner.id)).toHaveLength(1);
	});

	it('categorizes a row whose usage record cannot be stored', async () => {
		const {owner} = await createOwner();
		const [id] = await seedRows(owner, ['Example Florist']);
		const insert = jest.spyOn(records, 'insert').mockRejectedValueOnce(new Error('Synthetic storage failure'));

		await app.get(CategorizationPipeline).processTransactionJob([id]);

		expect(insert).toHaveBeenCalledTimes(1);
		expect(await transactions.findOneByOrFail({id})).toMatchObject({
			category: 'SHOPPING',
			categoryStatus: 'COMPLETED',
		});
		expect(await recordsOf(owner.id)).toEqual([]);
	});
});
