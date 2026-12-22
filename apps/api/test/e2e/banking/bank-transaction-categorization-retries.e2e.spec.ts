import {Messages} from '@anthropic-ai/sdk/resources/messages';
import {getQueueToken} from '@nestjs/bullmq';
import {Job, JobType, Queue} from 'bullmq';

import {BankTransactionCategorizationUnavailableError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';

import {enableAiCategorizationE2e, enableAiCategorizationWebSearchE2e, getApp} from '../../setup/e2e.setup';
import {HOURLY_SWEEP, categorizeJob, withoutSending} from '../../utils/ai-categorization';
import {bankRow, named} from '../../utils/bank-rows';
import {mockModelAnswers} from '../../utils/categorization-model';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableAiCategorizationWebSearchE2e();

const CARD_PURCHASE = {
	transactionType: 'CARD_PAYMENT',
	bankTransactionDescription: 'Card purchase',
	bookingDate: '2026-09-02',
	amount: '-12.00',
} as const;
const UNAVAILABLE = 'Claude categorization is temporarily unavailable.';

function reply(category: string) {
	return {
		stop_reason: 'tool_use',
		usage: {server_tool_use: {web_search_requests: 0}},
		content: [
			{
				type: 'tool_use',
				id: 'toolu_synthetic',
				name: 'StructuredOutput',
				input: {
					lookUpMerchant: false,
					classifications: [
						{correlationId: '0', category, confidence: 0.9, evidenceType: 'MCC', suggestions: []},
					],
				},
			},
		],
	};
}

describe('Bank transaction categorization retries', () => {
	jest.setTimeout(30_000);

	const queue = () => getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

	afterEach(async () => {
		jest.restoreAllMocks();
		for (const job of await queue().getJobs(['delayed']))
			if (job.name === CATEGORIZE_BANK_TRANSACTIONS_JOB) await job.remove();
	});

	it('keeps a row pending, with its category, when its call is unavailable, then completes it at the hourly sweep', async () => {
		const model = mockModelAnswers();
		model.categorize.mockRejectedValue(new BankTransactionCategorizationUnavailableError());
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				shop: bankRow('2026-09-03', '-23.00', {...named('Example Shop'), categoryStatus: 'PENDING'}),
			}),
		);

		await expect(runJob({...categorizeJob([ids.shop]), attempts: 1})).rejects.toThrow('ended failed');

		expect(await storedRow(ids.shop)).toMatchObject({
			category: 'SHOPPING',
			categoryStatus: 'PENDING',
			categoryLastError: UNAVAILABLE,
		});
		expect(model.categorize).toHaveBeenCalledTimes(1);
		const searchTrace = {
			queries: ['Example Shop'],
			sourceDomains: ['example.test'],
			evidenceType: 'PURCHASE_CONTEXT' as const,
		};
		model.answerWith({category: 'GROCERIES', searchTrace});
		await runJob(HOURLY_SWEEP);
		expect(
			await waitFor(
				() => storedRow(ids.shop),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({category: 'GROCERIES', categorySearchTrace: searchTrace, categoryLastError: null});
	});

	it.each([
		{problem: 'rate-limits it', apiError: {status: 429}},
		{
			problem: 'reports a credit balance too low',
			apiError: {
				status: 400,
				error: {
					type: 'error',
					error: {
						type: 'invalid_request_error',
						message: 'Your credit balance is too low to access the API.',
					},
				},
			},
		},
	])('keeps a row pending while the API $problem, and retries the job a minute later', async ({apiError}) => {
		const create = jest.spyOn(Messages.prototype, 'create').mockRejectedValue(apiError);
		const {agent} = await createOwner();
		const {ids} = await storeNamedRows(agent, {shop: {...CARD_PURCHASE, ...named('Example Shop')}});
		const rowJobs = async (states: JobType[]) =>
			(await queue().getJobs(states)).filter((job: Job<{transactionIds?: string[]}> | undefined) =>
				job?.data.transactionIds?.includes(ids.shop),
			);

		const [retry] = await waitFor(
			() => rowJobs(['delayed']),
			(jobs) => jobs.length === 1,
		);

		expect(retry.delay).toBe(60_000);
		expect(retry.attemptsMade).toBe(1);
		expect(await storedRow(ids.shop)).toMatchObject({
			category: null,
			categoryStatus: 'PENDING',
			categorySource: null,
			categoryLastError: UNAVAILABLE,
		});
		const response = await agent.get(`/bank-transactions/${ids.shop}`).expect(200);
		expect(response.body).toMatchObject({category: null, categoryStatus: 'PENDING'});
		await runJob(HOURLY_SWEEP);
		await waitFor(
			() => rowJobs(['waiting', 'active', 'prioritized']),
			(jobs) => jobs.length === 0,
		);
		expect(create).toHaveBeenCalledTimes(1);

		create.mockResolvedValue(reply('EATING_OUT') as never);
		await Promise.all((await rowJobs(['delayed'])).map((job) => job.promote()));
		expect(
			await waitFor(
				() => storedRow(ids.shop),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({
			category: 'EATING_OUT',
			categorySource: 'AI',
			categoryProvider: 'claude-api',
			categoryLastError: null,
		});
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		expect(create).toHaveBeenCalledTimes(2);
	});

	it.each([
		{
			problem: 'a reply cut off at the token limit',
			fail: (create: jest.SpyInstance) =>
				create.mockResolvedValue({
					stop_reason: 'max_tokens',
					usage: {server_tool_use: {web_search_requests: 0}},
					content: [{type: 'text', text: '{"classifications":[{"correlationId":"0","cate'}],
				}),
			lastError: 'Claude returned an invalid categorization response.',
		},
		{
			problem: 'a request the API rejects',
			fail: (create: jest.SpyInstance) => create.mockRejectedValue({status: 400}),
			lastError: 'Claude categorization request failed.',
		},
	])(
		'retries $problem twice within seconds, then leaves the row failed for the hourly sweep to skip',
		async ({fail, lastError}) => {
			const create = jest.spyOn(Messages.prototype, 'create');
			fail(create);
			const {agent} = await createOwner();
			const {ids} = await storeNamedRows(agent, {shop: {...CARD_PURCHASE, ...named('Example Shop')}});

			await waitFor(
				async () => create.mock.calls.length,
				(calls) => calls === 3,
			);
			await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
			const failed = {category: null, categoryStatus: 'FAILED', categoryLastError: lastError};
			expect(await storedRow(ids.shop)).toMatchObject(failed);

			create.mockResolvedValue(reply('EATING_OUT') as never);
			await runJob(HOURLY_SWEEP);
			await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
			expect(await storedRow(ids.shop)).toMatchObject(failed);
			expect(create).toHaveBeenCalledTimes(3);
		},
	);
});
