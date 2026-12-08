import {type MessageCreateParamsNonStreaming, Messages} from '@anthropic-ai/sdk/resources/messages';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';

import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableAiCategorizationWebSearchE2e,
	getApp,
	limitAiFreePoolE2e,
	limitBraveSearchesE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableAiCategorizationWebSearchE2e();
startNewAccountsFileFirstE2e();
limitBraveSearchesE2e({free: 2, subscriber: 3});
limitAiFreePoolE2e({usd: 1, historyStopUsd: 1, newestRows: 150});

const USAGE = {input_tokens: 100, output_tokens: 10, server_tool_use: {web_search_requests: 0}};
const SEARCH_RESULTS = [{title: 'Example result', hostname: 'example.test', snippet: 'A synthetic shop.'}];

async function answer(request: MessageCreateParamsNonStreaming) {
	const input = JSON.parse(request.messages[0].content as string) as {
		transactions: {correlationId: string}[];
		merchantSearch?: unknown;
	};
	const classifications = input.transactions.map(({correlationId}) => ({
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
				input: {lookUpMerchant: !input.merchantSearch, classifications},
			},
		],
	};
}
const create = jest.spyOn(Messages.prototype, 'create').mockImplementation(answer as never);
const search = jest.spyOn(BraveWebSearchClient.prototype, 'search').mockResolvedValue(SEARCH_RESULTS);

describe('Brave search budgets', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let accounts: Repository<Account>;
	let usageRecords: Repository<AiUsageRecord>;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		app = getApp();
		accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
		usageRecords = app.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		now = jest.spyOn(app.get(Clock), 'now');
	});

	beforeEach(() => {
		create.mockClear();
		search.mockClear();
	});

	afterAll(() => jest.restoreAllMocks());

	function setToday(day: string): void {
		now.mockImplementation(() => new Date(`${day}T12:00:00Z`));
	}

	async function createOwner({bankSync = false} = {}): Promise<TestAgent> {
		return (await createAccount({bankSync})).agent;
	}

	async function createAccount({bankSync = false} = {}): Promise<{id: string; agent: TestAgent}> {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		if (bankSync) await accounts.update(id, {bankSyncEnabled: true});
		return {id, agent};
	}

	/** Imports one card payment for each merchant, so each one is its own lookup. */
	async function importMerchants(agent: TestAgent, iban: string, names: readonly string[]): Promise<void> {
		const entries = names.map((info, index) => ({
			amount: '10.00',
			indicator: 'DBIT' as const,
			bookingDate: `2026-02-${String(index + 10)}`,
			info,
		}));
		await agent
			.post('/bank-imports')
			.attach('files', Buffer.from(camt053([{iban, entries}])), 'statement.xml')
			.expect(201);
	}

	async function transactions(agent: TestAgent): Promise<BankTransactionResponse[]> {
		return ((await agent.get('/bank-transactions').expect(200)).body as {transactions: BankTransactionResponse[]})
			.transactions;
	}

	async function categorized(agent: TestAgent, count: number): Promise<void> {
		await waitFor(
			() => transactions(agent),
			(rows) => rows.length === count && rows.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);
	}

	const callsAfterLookup = () =>
		create.mock.calls.filter(([request]) => JSON.parse(request.messages[0].content as string).merchantSearch);

	it("searches for free accounts' lookups until the month's free budget is used, then keeps the first answer without a search", async () => {
		setToday('2026-03-15');
		const first = await createOwner();
		const second = await createOwner();

		await importMerchants(first, 'NL91ABNA0417164300', ['Example Bookshop', 'Example Bakery']);
		await categorized(first, 2);
		await importMerchants(second, 'DE89370400440532013000', ['Example Florist', 'Example Cafe']);
		await categorized(second, 2);

		expect(search).toHaveBeenCalledTimes(2);
		expect(callsAfterLookup()).toHaveLength(2);
		expect(create.mock.calls.length - callsAfterLookup().length).toBe(4);
	});

	it("searches for an account with bank sync up to the subscriber budget, after free accounts' budget is used", async () => {
		setToday('2026-04-15');
		const free = await createOwner();
		await importMerchants(free, 'NL91ABNA0417164300', ['Example Bookshop', 'Example Bakery', 'Example Florist']);
		await categorized(free, 3);
		expect(search).toHaveBeenCalledTimes(2);
		search.mockClear();

		const subscriber = await createOwner({bankSync: true});
		await importMerchants(subscriber, 'DE89370400440532013000', [
			'Example Bookshop',
			'Example Bakery',
			'Example Florist',
			'Example Cafe',
		]);
		await categorized(subscriber, 4);

		expect(search).toHaveBeenCalledTimes(3);
	});

	it('counts searches again from the first day of a new month', async () => {
		setToday('2026-05-31');
		const owner = await createOwner();
		await importMerchants(owner, 'NL91ABNA0417164300', ['Example Bookshop', 'Example Bakery', 'Example Florist']);
		await categorized(owner, 3);
		expect(search).toHaveBeenCalledTimes(2);
		search.mockClear();

		setToday('2026-06-01');
		await importMerchants(owner, 'DE89370400440532013000', ['Example Cafe', 'Example Gadgets', 'Example Garage']);
		await categorized(owner, 6);

		expect(search).toHaveBeenCalledTimes(2);
	});

	it("starts no further model call in a free account's job once free spend reaches the pool, and lets the rest wait for the next credit period", async () => {
		setToday('2026-07-15');
		const {id, agent} = await createAccount();
		// The first call's spend takes free accounts to the pool.
		create.mockImplementationOnce((async (request: MessageCreateParamsNonStreaming) => {
			await usageRecords.insert({
				accountId: id,
				kind: 'CATEGORIZE',
				model: 'claude-haiku-5-5',
				inputTokens: 0,
				cacheReadTokens: 0,
				cacheWriteTokens: 0,
				outputTokens: 0,
				searches: 0,
				costUsd: '1.00',
				createdAt: new Date('2026-07-15T12:00:00Z'),
			});
			return answer(request);
		}) as never);

		await importMerchants(agent, 'NL91ABNA0417164300', ['Example Bookshop', 'Example Bakery']);

		const rows = await waitFor(
			() => transactions(agent),
			(found) =>
				found.length === 2 &&
				found.every(
					({categoryStatus, categoryWaitingUntil}) => categoryStatus === 'COMPLETED' || categoryWaitingUntil,
				),
		);
		expect(
			rows.map(({categoryStatus, categoryWaitingUntil}) => [categoryStatus, categoryWaitingUntil]).sort(),
		).toEqual([
			['COMPLETED', null],
			['PENDING', '2026-08-01'],
		]);
		expect(create).toHaveBeenCalledTimes(1);
		expect(search).not.toHaveBeenCalled();
	});
});
