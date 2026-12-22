import {Messages} from '@anthropic-ai/sdk/resources/messages';
import {getQueueToken} from '@nestjs/bullmq';
import type {TestBankTransactionInput} from '@wisp/contracts';
import {Job, JobType, Queue} from 'bullmq';

import type {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';

import {enableAiCategorizationE2e, enableAiCategorizationWebSearchE2e, getApp} from '../../setup/e2e.setup';
import {HOURLY_SWEEP, categorizeJob, runStartUpSweep, withoutSending} from '../../utils/ai-categorization';
import {connectBank, mockBankProvider, synchronizeQueued} from '../../utils/bank-provider';
import {bankRow, named} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {MODEL_ANSWER, mockModelAnswers} from '../../utils/categorization-model';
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

const INVALID_RESPONSE = 'Claude returned an invalid categorization response.';

const answersFor = (inputs: readonly {correlationId: string}[]) =>
	inputs.map(({correlationId}) => ({...MODEL_ANSWER, correlationId}));

function givenCategory({
	category,
	categorySource,
	categoryConfidence,
	categoryProvider,
	categoryModel,
	categoryAppliedInputHash,
}: BankTransaction) {
	return {
		category,
		categorySource,
		categoryConfidence,
		categoryProvider,
		categoryModel,
		categoryAppliedInputHash,
	};
}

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

	const sentIds = ({categorize}: ReturnType<typeof mockModelAnswers>) =>
		categorize.mock.calls.map(([inputs]) => inputs.map(({correlationId}) => correlationId));

	async function storePurchases<Name extends string>(shops: Record<Name, string>) {
		const {agent} = await createOwner();
		const rows = Object.fromEntries(
			Object.entries<string>(shops).map(([name, shop]) => [name, {...CARD_PURCHASE, ...named(shop)}]),
		) as Record<Name, TestBankTransactionInput>;
		const {ids} = await withoutSending(() => storeNamedRows(agent, rows));
		return {agent, ids};
	}

	const queued = {categoryStatus: 'PENDING'} as const;

	async function storeCategorizedRows(names: {sameInput: string; olderInput: string}) {
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				sameInput: bankRow('2026-09-03', '-23.00', {...named(names.sameInput), ...queued}),
				olderInput: bankRow('2026-09-03', '-24.00', {
					...named(names.olderInput),
					...queued,
					categorySource: 'HISTORY',
				}),
				working: {...CARD_PURCHASE, ...named('Example Bakery'), ...queued},
			}),
		);
		const {transactionRows} = bankingRepositories();
		const metadata = {categoryConfidence: '0.900', categoryProvider: 'claude-api', categoryModel: 'earlier-model'};
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores no waiting row that had an answer before.
		await transactionRows.update(ids.sameInput, {
			...metadata,
			categoryAppliedInputHash: (await storedRow(ids.sameInput)).categoryInputHash,
		});
		await transactionRows.update(ids.olderInput, {...metadata, categoryAppliedInputHash: 'older-input'});
		const given = async () => [
			givenCategory(await storedRow(ids.sameInput)),
			givenCategory(await storedRow(ids.olderInput)),
		];
		return {ids, given};
	}

	it('keeps rows pending, with the category of the same or an older input, when their call is unavailable, then completes them at the hourly sweep', async () => {
		const model = mockModelAnswers();
		model.categorize.mockRejectedValue(new BankTransactionCategorizationUnavailableError());
		const {ids, given} = await storeCategorizedRows({sameInput: 'Example Shop', olderInput: 'Example Cafe'});
		const before = await given();

		await expect(runJob({...categorizeJob(Object.values(ids)), attempts: 1})).rejects.toThrow('ended failed');

		expect(await given()).toEqual(before);
		for (const id of Object.values(ids))
			expect(await storedRow(id)).toMatchObject({categoryStatus: 'PENDING', categoryLastError: UNAVAILABLE});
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
				() => storedRow(ids.sameInput),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({category: 'GROCERIES', categorySearchTrace: searchTrace, categoryLastError: null});
	});

	it('fails only the rows of a merchant whose call failed, with their category kept, and sends only those again', async () => {
		const model = mockModelAnswers();
		const {ids, given} = await storeCategorizedRows({sameInput: 'Example Cafe', olderInput: 'Example Cafe'});
		const refusedOnce = new Set([ids.sameInput]);
		model.categorize.mockImplementation(async (inputs) => {
			if (refusedOnce.delete(inputs[0].correlationId))
				throw new BankTransactionCategorizationProviderError(INVALID_RESPONSE, true);
			return answersFor(inputs);
		});
		const before = await given();
		const failing = [ids.sameInput, ids.olderInput];
		const job = {...categorizeJob([...failing, ids.working]), attempts: 1};

		await expect(runJob(job)).rejects.toThrow('ended failed');

		expect(await given()).toEqual(before);
		for (const id of failing)
			expect(await storedRow(id)).toMatchObject({categoryStatus: 'FAILED', categoryLastError: INVALID_RESPONSE});
		const completed = {category: 'EATING_OUT', categoryStatus: 'COMPLETED', categoryLastError: null};
		expect(await storedRow(ids.working)).toMatchObject(completed);

		await runJob(job);

		for (const id of failing) expect(await storedRow(id)).toMatchObject(completed);
		expect(sentIds(model)).toEqual([failing, [ids.working], failing]);
	});

	it('leaves the rest of a batch for the hourly sweep, without further calls, once one call is unavailable, and keeps a choice the owner made meanwhile', async () => {
		const model = mockModelAnswers();
		const {agent, ids} = await storePurchases({
			resolved: 'Example Shop',
			unavailable: 'Example Cafe',
			chosen: 'Example Cafe',
			waiting: 'Example Bakery',
		});
		model.categorize.mockImplementation(async (inputs) => {
			if (inputs[0].correlationId === ids.resolved) return answersFor(inputs);
			await agent.patch(`/bank-transactions/${ids.chosen}/category`).send({category: 'TRAVEL'}).expect(200);
			throw new BankTransactionCategorizationUnavailableError();
		});

		await expect(runJob({...categorizeJob(Object.values(ids)), attempts: 1})).rejects.toThrow('ended failed');

		expect(sentIds(model)).toEqual([[ids.resolved], [ids.unavailable, ids.chosen]]);
		expect(await storedRow(ids.resolved)).toMatchObject({category: 'EATING_OUT', categoryStatus: 'COMPLETED'});
		for (const id of [ids.unavailable, ids.waiting])
			expect(await storedRow(id)).toMatchObject({
				category: null,
				categoryStatus: 'PENDING',
				categoryLastError: UNAVAILABLE,
			});
		expect(await storedRow(ids.chosen)).toMatchObject({
			category: 'TRAVEL',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
			categoryLastError: null,
		});

		model.answerWith();
		await runJob(HOURLY_SWEEP);
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		for (const id of [ids.unavailable, ids.waiting])
			expect(await storedRow(id)).toMatchObject({category: 'EATING_OUT', categoryStatus: 'COMPLETED'});
	});

	it('before each later call of a batch, renews its claim on the waiting rows and sends only those it holds', async () => {
		const model = mockModelAnswers();
		const {agent, ids} = await storePurchases({
			first: 'Example Shop',
			chosen: 'Example Cafe',
			middle: 'Example Bakery',
			last: 'Example Kiosk',
		});
		const claimsOfLast: number[] = [];
		model.categorize.mockImplementation(async (inputs) => {
			claimsOfLast.push((await storedRow(ids.last)).categoryUpdatedAt!.getTime());
			if (inputs[0].correlationId === ids.first)
				await agent.patch(`/bank-transactions/${ids.chosen}/category`).send({category: 'TRAVEL'}).expect(200);
			return answersFor(inputs);
		});

		await runJob(categorizeJob(Object.values(ids)));

		expect(sentIds(model)).toEqual([[ids.first], [ids.middle], [ids.last]]);
		expect(claimsOfLast[1]).toBeGreaterThan(claimsOfLast[0]);
		expect(await storedRow(ids.chosen)).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	it('categorizes the rows it could prepare and fails the job, for a retry, when another row cannot be written', async () => {
		const model = mockModelAnswers();
		model.answerWith();
		const {ids} = await storePurchases({failing: 'Example Cafe', prepared: 'Example Shop'});
		const {transactionRows} = bankingRepositories();
		await transactionRows.update(Object.values(ids), {categoryInputHash: 'older-input'});
		const update = transactionRows.update.bind(transactionRows);
		const refresh = jest.spyOn(transactionRows, 'update').mockImplementation(async (criteria, values) => {
			if ((criteria as {id: string}).id === ids.failing) throw new Error('Synthetic connection loss');
			return update(criteria, values);
		});
		const job = {...categorizeJob(Object.values(ids)), attempts: 1};

		await expect(runJob(job)).rejects.toThrow('ended failed');

		refresh.mockRestore();
		expect(sentIds(model)).toEqual([[ids.prepared]]);
		expect(await storedRow(ids.prepared)).toMatchObject({category: 'EATING_OUT', categoryStatus: 'COMPLETED'});
		expect(await storedRow(ids.failing)).toMatchObject({category: null, categoryStatus: 'PENDING'});
		await runJob(job);
		expect(sentIds(model)).toEqual([[ids.prepared], [ids.failing]]);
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
		expect(retry.opts.attempts).toBe(6);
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

	it('sends a row waiting for a retry at once when the bank changes its text', async () => {
		const model = mockModelAnswers();
		model.categorize.mockRejectedValue(new BankTransactionCategorizationUnavailableError());
		const provider = await mockBankProvider();
		const {connection, bankAccount} = await connectBank(provider);
		const sync = (description: string) =>
			synchronizeQueued(provider, connection.id, [
				{
					providerTransactionId: 'example-waiting-purchase',
					bookingDate: '2026-09-02',
					valueDate: '2026-09-02',
					amount: '12.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					description,
				},
			]);
		await sync('Example Shop');
		await waitFor(
			() => queue().getJobs(['delayed']),
			(jobs) => jobs.some(({name}) => name === CATEGORIZE_BANK_TRANSACTIONS_JOB),
		);
		model.answerWith();

		await sync('Example Bakery');

		await waitFor(
			() => bankingRepositories().transactionRows.findOneByOrFail({bankAccountId: bankAccount.id}),
			({categoryStatus}) => categoryStatus === 'COMPLETED',
		);
		expect([...model.inputs().values()].map(({description}) => description)).toEqual(['Example Bakery']);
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
			lastError: INVALID_RESPONSE,
		},
		{
			problem: 'a request the API rejects',
			fail: (create: jest.SpyInstance) => create.mockRejectedValue({status: 400}),
			lastError: 'Claude categorization request failed.',
		},
	])(
		'retries $problem twice within seconds, then leaves the row failed, for the hourly sweep to skip and the next start to send',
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

			await runStartUpSweep();
			await waitFor(
				() => storedRow(ids.shop),
				(row) => row.categoryStatus === 'COMPLETED',
			);
		},
	);
});
