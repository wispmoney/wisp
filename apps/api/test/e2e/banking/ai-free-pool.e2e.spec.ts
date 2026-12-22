import {getQueueToken} from '@nestjs/bullmq';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {In, Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, THIRD_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	getApp,
	limitAiAllowancesE2e,
	limitAiFreePoolE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {
	HOURLY_SWEEP,
	allCompleted,
	categorizationOf,
	completedOrWaiting,
	importShopRows,
	listedRows,
	modelSpend,
	runStartUpSweep,
	setBankSync,
} from '../../utils/ai-categorization';
import {bankingRepositories} from '../../utils/banking-repositories';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
startNewAccountsFileFirstE2e();
limitAiFreePoolE2e({usd: 1, historyStopUsd: 0.9, newestRows: 2});
limitAiAllowancesE2e({free: {max: 10, dailyRefill: 1}, subscriber: {max: 10, dailyRefill: 1}});

const categorize = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize')
	.mockImplementation(
		async (
			transactions: readonly BankTransactionCategorizationInput[],
		): Promise<readonly BankTransactionCategorizationResult[]> =>
			transactions.map(({correlationId}) => ({
				correlationId,
				category: 'SHOPPING',
				confidence: 0.9,
				provider: 'claude-api',
				model: 'test-model',
			})),
	);

describe('Free AI pool', () => {
	jest.setTimeout(30_000);

	let accounts: Repository<Account>;
	let usageRecords: Repository<AiUsageRecord>;
	let queue: Queue;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		accounts = getApp().get<Repository<Account>>(getRepositoryToken(Account));
		usageRecords = getApp().get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		queue = getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		now = jest.spyOn(getApp().get(Clock), 'now');
	});

	beforeEach(() => categorize.mockClear());

	afterAll(() => jest.restoreAllMocks());

	// apps/api/docs/ai-limits.md, "Free pool": free accounts share one pool per calendar month, so each test spends in its own month.
	function setToday(day: string): void {
		now.mockImplementation(() => new Date(`${day}T12:00:00+01:00`));
	}

	async function recordSpend(costUsd: string, plan: 'free' | 'subscriber' | 'deleted' = 'free'): Promise<void> {
		let accountId: string | null = null;
		if (plan !== 'deleted') {
			({id: accountId} = await createOwner());
			await setBankSync(accountId, plan === 'subscriber');
		}
		await usageRecords.insert(modelSpend(accountId, costUsd, getApp().get(Clock).now()));
	}

	it("categorizes each free account's newest rows and lets older history wait for the next credit period once free spend passes the history stop", async () => {
		setToday('2025-01-15');
		await recordSpend('0.50');
		await recordSpend('0.45', 'deleted');
		await recordSpend('0.50', 'subscriber');
		const first = await createOwner();
		const second = await createOwner();

		await importShopRows(first.agent, EXAMPLE_IBAN, ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
		await importShopRows(second.agent, OTHER_EXAMPLE_IBAN, ['2026-02-01', '2026-02-02', '2026-02-03']);

		const reset = '2025-02-01';
		expect(await waitFor(() => categorizationOf(first.agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-01-04', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-01-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
		expect(await waitFor(() => categorizationOf(second.agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-02-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-02-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-02-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);

		await importShopRows(first.agent, THIRD_EXAMPLE_IBAN, ['2026-01-05']);
		expect(
			await waitFor(
				() => categorizationOf(first.agent),
				(found) => found.length === 5 && found[0].categoryStatus === 'COMPLETED',
			),
		).toEqual([
			{description: 'Example Shop 2026-01-05', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-04', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-01-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
	});

	it("lets every free row wait once free spend reaches the pool while a subscriber's rows are categorized, and sends the waiting rows in the next credit period", async () => {
		setToday('2025-03-15');
		const failed = await createOwner();
		categorize.mockRejectedValueOnce(new BankTransactionCategorizationProviderError('Synthetic failure', false));
		await importShopRows(failed.agent, THIRD_EXAMPLE_IBAN, ['2026-02-15']);
		await waitFor(
			() => categorizationOf(failed.agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'FAILED'),
		);
		await recordSpend('1.00');
		await runStartUpSweep();
		const first = await createOwner();
		const second = await createOwner();
		const subscriber = await createOwner();
		await setBankSync(subscriber.id, true);

		await importShopRows(first.agent, EXAMPLE_IBAN, ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04']);
		await importShopRows(second.agent, OTHER_EXAMPLE_IBAN, ['2026-04-01', '2026-04-02']);
		await importShopRows(subscriber.agent, EXAMPLE_IBAN, ['2026-05-01', '2026-05-02', '2026-05-03']);

		const reset = '2025-04-01';
		expect(
			(await waitFor(() => categorizationOf(first.agent), completedOrWaiting)).map(
				({categoryWaitingUntil}) => categoryWaitingUntil,
			),
		).toEqual([reset, reset, reset, reset]);
		expect(
			(await waitFor(() => categorizationOf(second.agent), completedOrWaiting)).map(
				({categoryWaitingUntil}) => categoryWaitingUntil,
			),
		).toEqual([reset, reset]);
		expect(allCompleted(await waitFor(() => categorizationOf(subscriber.agent), completedOrWaiting))).toBe(true);
		expect(await waitFor(() => categorizationOf(failed.agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-02-15', categoryStatus: 'FAILED', categoryWaitingUntil: reset},
		]);

		categorize.mockClear();
		setToday(reset);
		await runJob(HOURLY_SWEEP);

		expect(await waitFor(() => categorizationOf(first.agent), allCompleted)).toHaveLength(4);
		expect(await waitFor(() => categorizationOf(second.agent), allCompleted)).toHaveLength(2);
		expect(await waitFor(() => categorizationOf(failed.agent), allCompleted)).toHaveLength(1);
	});

	it("sends each account's newest rows before older history queued earlier", async () => {
		setToday('2025-05-15');
		const first = await createOwner();
		const second = await createOwner();

		await queue.pause();
		try {
			await importShopRows(first.agent, EXAMPLE_IBAN, ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04']);
			await importShopRows(second.agent, OTHER_EXAMPLE_IBAN, ['2026-09-01', '2026-09-02']);
		} finally {
			await queue.resume();
		}

		await waitFor(() => categorizationOf(first.agent), allCompleted);
		await waitFor(() => categorizationOf(second.agent), allCompleted);
		expect(categorize.mock.calls.map(([inputs]) => inputs.map(({bookingDate}) => bookingDate).sort())).toEqual([
			['2026-08-03', '2026-08-04'],
			['2026-09-01', '2026-09-02'],
			['2026-08-01', '2026-08-02'],
		]);
	});

	it('lets rows an operator re-run marks wait for the next credit period once free spend reaches the pool', async () => {
		setToday('2025-06-15');
		const {agent} = await createOwner();
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-10-01', '2026-10-02']);
		await waitFor(() => categorizationOf(agent), allCompleted);
		await recordSpend('1.00');
		categorize.mockClear();

		const ids = (await listedRows(agent)).map(({id}) => id);
		// apps/api/docs/ai-limits.md, "AI allowance": an operator re-runs categorized rows by marking them in the database.
		await bankingRepositories().transactionRows.update(
			{id: In(ids)},
			{categoryStatus: 'PENDING', categoryRerunAt: new Date()},
		);
		await runJob(HOURLY_SWEEP);

		const reset = '2025-07-01';
		const marked = await waitFor(
			() => bankingRepositories().transactionRows.find({where: {id: In(ids)}, order: {bookingDate: 'DESC'}}),
			(found) => found.every(({categoryWaitingUntil}) => categoryWaitingUntil !== null),
		);
		expect(
			marked.map(({categoryStatus, categoryWaitingUntil}) => ({categoryStatus, categoryWaitingUntil})),
		).toEqual([
			{categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
		expect(categorize).not.toHaveBeenCalled();
	});

	it("lets a free row past the pool wait until the later of the pool's reset and its allowance's refill", async () => {
		setToday('2025-08-31');
		await recordSpend('1.00');
		const {id, agent} = await createOwner();
		await accounts.update(id, {aiAllowanceBalance: 1, aiAllowanceUpdatedOn: '2025-08-31'});

		await importShopRows(agent, EXAMPLE_IBAN, ['2026-06-01', '2026-06-02', '2026-06-03']);

		const reset = '2025-09-01';
		expect(await waitFor(() => categorizationOf(agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-06-03', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-06-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{
				description: 'Example Shop 2026-06-01',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: '2025-09-02',
			},
		]);
	});

	it("categorizes only the newest rows of a queued free account's job once free spend passes the history stop, and lets the rest wait", async () => {
		setToday('2025-10-15');
		const {agent} = await createOwner();

		await queue.pause();
		try {
			await importShopRows(agent, EXAMPLE_IBAN, ['2026-07-01', '2026-07-02', '2026-07-03']);
			await recordSpend('0.95');
		} finally {
			await queue.resume();
		}

		const reset = '2025-11-01';
		expect(await waitFor(() => categorizationOf(agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-07-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-07-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-07-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
	});
});
