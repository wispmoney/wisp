import {type MessageCreateParamsNonStreaming, Messages} from '@anthropic-ai/sdk/resources/messages';
import {getRepositoryToken} from '@nestjs/typeorm';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {Clock} from '@core/time/clock';
import {BraveWebSearchClient} from '@modules/banking/categorization/providers/brave-web-search.client';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableAiCategorizationWebSearchE2e,
	getApp,
	limitAiFreePoolE2e,
	limitBraveSearchesE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {
	allCompleted,
	completedOrWaiting,
	importEntries,
	listedRows,
	modelSpend,
	setBankSync,
} from '../../utils/ai-categorization';
import {createOwner} from '../../utils/owner';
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

	let usageRecords: Repository<AiUsageRecord>;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		usageRecords = getApp().get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		now = jest.spyOn(getApp().get(Clock), 'now');
	});

	beforeEach(() => {
		create.mockClear();
		search.mockClear();
	});

	afterAll(() => jest.restoreAllMocks());

	function setToday(day: string): void {
		now.mockImplementation(() => new Date(`${day}T12:00:00Z`));
	}

	function importMerchants(agent: TestAgent, iban: string, names: readonly string[]): Promise<void> {
		return importEntries(
			agent,
			iban,
			names.map((info, index) => ({
				amount: '10.00',
				indicator: 'DBIT',
				bookingDate: `2026-02-${String(index + 10)}`,
				info,
			})),
		);
	}

	async function categorized(agent: TestAgent, count: number): Promise<void> {
		await waitFor(
			() => listedRows(agent),
			(rows) => rows.length === count && allCompleted(rows),
		);
	}

	const callsAfterLookup = () =>
		create.mock.calls.filter(([request]) => JSON.parse(request.messages[0].content as string).merchantSearch);

	it("searches for free accounts' lookups until the month's free budget is used, then keeps the first answer without a search", async () => {
		setToday('2026-03-15');
		const {agent: first} = await createOwner();
		const {agent: second} = await createOwner();

		await importMerchants(first, EXAMPLE_IBAN, ['Example Bookshop', 'Example Bakery']);
		await categorized(first, 2);
		await importMerchants(second, OTHER_EXAMPLE_IBAN, ['Example Florist', 'Example Cafe']);
		await categorized(second, 2);

		expect(search).toHaveBeenCalledTimes(2);
		expect(callsAfterLookup()).toHaveLength(2);
		expect(create.mock.calls.length - callsAfterLookup().length).toBe(4);
	});

	it("searches for an account with bank sync up to the subscriber budget, after free accounts' budget is used", async () => {
		setToday('2026-04-15');
		const {agent: free} = await createOwner();
		await importMerchants(free, EXAMPLE_IBAN, ['Example Bookshop', 'Example Bakery', 'Example Florist']);
		await categorized(free, 3);
		expect(search).toHaveBeenCalledTimes(2);
		search.mockClear();

		const {id: subscriberId, agent: subscriber} = await createOwner();
		await setBankSync(subscriberId, true);
		await importMerchants(subscriber, OTHER_EXAMPLE_IBAN, [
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
		const {agent: owner} = await createOwner();
		await importMerchants(owner, EXAMPLE_IBAN, ['Example Bookshop', 'Example Bakery', 'Example Florist']);
		await categorized(owner, 3);
		expect(search).toHaveBeenCalledTimes(2);
		search.mockClear();

		setToday('2026-06-01');
		await importMerchants(owner, OTHER_EXAMPLE_IBAN, ['Example Cafe', 'Example Gadgets', 'Example Garage']);
		await categorized(owner, 6);

		expect(search).toHaveBeenCalledTimes(2);
	});

	it("starts no further model call in a free account's job once free spend reaches the pool, and lets the rest wait for the next credit period", async () => {
		setToday('2026-07-15');
		const {id, agent} = await createOwner();
		create.mockImplementationOnce((async (request: MessageCreateParamsNonStreaming) => {
			await usageRecords.insert(modelSpend(id, '1.00', new Date('2026-07-15T12:00:00Z')));
			return answer(request);
		}) as never);

		await importMerchants(agent, EXAMPLE_IBAN, ['Example Bookshop', 'Example Bakery']);

		const rows = await waitFor(
			() => listedRows(agent),
			(found) => found.length === 2 && completedOrWaiting(found),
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
