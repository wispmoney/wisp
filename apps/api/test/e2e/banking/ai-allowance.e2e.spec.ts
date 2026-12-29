import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {AiAllowance, BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {ConfigurationService} from '@core/config/config.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
	MerchantIdentificationInput,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {
	CHECK_MERCHANT_SITES_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableMerchantLogosE2e,
	getApp,
	limitAiAllowancesE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {
	HOURLY_SWEEP,
	allCompleted,
	categorizationOf,
	categorizeJob,
	completedOrWaiting,
	importShopRows,
	listedRows,
	modelSpend,
	runStartUpSweep,
	setBankSync,
	withoutSending,
} from '../../utils/ai-categorization';
import {deadlockOnce} from '../../utils/deadlock';
import {type JobRef, runJob, waitForIdleQueue} from '../../utils/job-utils';
import {storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {aroundQuery} from '../../utils/query-utils';
import {holdRow, rowLock, waitFor, waitForLocks} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableMerchantLogosE2e();
startNewAccountsFileFirstE2e();
limitAiAllowancesE2e({free: {max: 3, dailyRefill: 2}, subscriber: {max: 6, dailyRefill: 4}});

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

const identify = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'identifyMerchants')
	.mockImplementation(async (inputs: readonly MerchantIdentificationInput[]) =>
		inputs.map(({correlationId}) => ({
			correlationId,
			kind: 'UNCLEAR' as const,
			brand: null,
			company: null,
			domain: null,
			domainConfident: false,
		})),
	);

const checkSites = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'checkMerchantSites')
	.mockImplementation(async (inputs) => inputs.map(({correlationId}) => ({correlationId, verdict: 'SAME'})));

describe('AI allowance', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let accounts: Repository<Account>;
	let transactions: Repository<BankTransaction>;
	let merchants: Repository<Merchant>;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		app = getApp();
		accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
		transactions = app.get<Repository<BankTransaction>>(getRepositoryToken(BankTransaction));
		merchants = app.get<Repository<Merchant>>(getRepositoryToken(Merchant));
		jest.spyOn(app.get(LogoDevClient), 'findLogo').mockResolvedValue({status: 'none'});
		jest.spyOn(MerchantSiteFetcher.prototype, 'fetch').mockRejectedValue(new Error('Synthetic offline site'));
		now = jest.spyOn(app.get(Clock), 'now');
	});

	beforeEach(() => {
		categorize.mockClear();
		identify.mockClear();
		checkSites.mockClear();
		now.mockImplementation(() => new Date());
	});

	afterAll(() => jest.restoreAllMocks());

	const today = () => dateInAppTimeZone(new Date());

	async function waitingSummary(agent: TestAgent) {
		const {waiting, waitingUntil} = (await agent.get('/bank-transactions/review-counts').expect(200)).body as {
			waiting: number;
			waitingUntil: string | null;
		};
		return {waiting, waitingUntil};
	}

	async function allowance(agent: TestAgent): Promise<AiAllowance> {
		return (await agent.get('/accounts/me/ai-allowance').expect(200)).body as AiAllowance;
	}

	async function waitingRows(agent: TestAgent): Promise<string[]> {
		const body = (await agent.get('/bank-transactions?filter[waiting]=true').expect(200)).body as {
			transactions: BankTransactionResponse[];
		};
		return body.transactions.map(({description}) => description ?? '');
	}

	function identifyJob(merchantId: string): JobRef {
		return {queue: MERCHANT_LOGO_QUEUE, job: IDENTIFY_MERCHANTS_JOB, data: {merchantIds: [merchantId]}};
	}

	it('categorizes the newest rows of an import within the allowance and lets the rest wait for the daily refill, newest first', async () => {
		const {agent} = await createOwner();
		const days = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];
		expect(await allowance(agent)).toEqual({left: 3, max: 3, dailyRefill: 2});

		await importShopRows(agent, EXAMPLE_IBAN, days);

		const tomorrow = addDays(today(), 1);
		const dayAfter = addDays(today(), 2);
		expect(await waitFor(() => categorizationOf(agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-03-07', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-06', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-05', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-04', categoryStatus: 'PENDING', categoryWaitingUntil: tomorrow},
			{description: 'Example Shop 2026-03-03', categoryStatus: 'PENDING', categoryWaitingUntil: tomorrow},
			{description: 'Example Shop 2026-03-02', categoryStatus: 'PENDING', categoryWaitingUntil: dayAfter},
			{description: 'Example Shop 2026-03-01', categoryStatus: 'PENDING', categoryWaitingUntil: dayAfter},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 4, waitingUntil: tomorrow});
		expect((await agent.get('/bank-transactions/review-counts').expect(200)).body.waitingLast).toBe(dayAfter);
		expect(await waitingRows(agent)).toEqual([
			'Example Shop 2026-03-04',
			'Example Shop 2026-03-03',
			'Example Shop 2026-03-02',
			'Example Shop 2026-03-01',
		]);
		expect(await allowance(agent)).toEqual({left: 0, max: 3, dailyRefill: 2});

		now.mockImplementation(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
		expect(await allowance(agent)).toEqual({left: 2, max: 3, dailyRefill: 2});
		await runJob(HOURLY_SWEEP);

		expect(
			await waitFor(
				() => categorizationOf(agent),
				(found) => found.filter(({categoryStatus}) => categoryStatus === 'COMPLETED').length === 5,
			),
		).toEqual([
			{description: 'Example Shop 2026-03-07', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-06', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-05', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-04', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-03-02', categoryStatus: 'PENDING', categoryWaitingUntil: dayAfter},
			{description: 'Example Shop 2026-03-01', categoryStatus: 'PENDING', categoryWaitingUntil: dayAfter},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 2, waitingUntil: dayAfter});
	});

	async function useAllowance(accountId: string, balance: number, updatedOn: string): Promise<void> {
		await accounts.update(accountId, {aiAllowanceBalance: balance, aiAllowanceUpdatedOn: updatedOn});
	}

	it('categorizes a bank imported later from the allowance refilled since it was used', async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 0, addDays(today(), -2));
		expect(await allowance(agent)).toEqual({left: 3, max: 3, dailyRefill: 2});

		await importShopRows(agent, OTHER_EXAMPLE_IBAN, ['2026-04-01', '2026-04-02', '2026-04-03']);

		expect(await waitFor(() => categorizationOf(agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-04-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-04-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-04-01', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
		]);
	});

	it('gives an account with bank sync the subscriber allowance', async () => {
		const {id, agent} = await createOwner();
		await setBankSync(id, true);
		expect(await allowance(agent)).toEqual({left: 3, max: 6, dailyRefill: 4});
		now.mockImplementation(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
		expect(await allowance(agent)).toEqual({left: 6, max: 6, dailyRefill: 4});
		const days = ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05', '2026-05-06', '2026-05-07'];

		await importShopRows(agent, EXAMPLE_IBAN, days);

		const found = await waitFor(() => categorizationOf(agent), completedOrWaiting);
		expect(found.filter(({categoryStatus}) => categoryStatus === 'COMPLETED')).toHaveLength(6);
		expect(found.at(-1)).toEqual({
			description: 'Example Shop 2026-05-01',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 2),
		});
	});

	it('keeps what a free account had refilled when it gets bank sync, and refills at the subscriber rate from then on', async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 0, addDays(today(), -1));

		await setBankSync(id, true);
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04']);

		const found = await waitFor(() => categorizationOf(agent), completedOrWaiting);
		expect(found.map(({categoryStatus}) => categoryStatus)).toEqual([
			'COMPLETED',
			'COMPLETED',
			'PENDING',
			'PENDING',
		]);
		expect(found.at(-1)?.categoryWaitingUntil).toBe(addDays(today(), 1));
	});

	it('takes no units for a failed model call, and one for each row when its retry lands', async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 2, today());
		categorize.mockRejectedValueOnce(new BankTransactionCategorizationProviderError('Synthetic failure', false));

		await importShopRows(agent, EXAMPLE_IBAN, ['2026-06-01', '2026-06-02']);
		await waitFor(
			() => categorizationOf(agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'FAILED'),
		);
		expect(await allowance(agent)).toEqual({left: 2, max: 3, dailyRefill: 2});
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		await runStartUpSweep();
		await waitFor(() => categorizationOf(agent), allCompleted);

		await importShopRows(agent, OTHER_EXAMPLE_IBAN, ['2026-06-04']);
		expect((await waitFor(() => categorizationOf(agent), completedOrWaiting))[0]).toEqual({
			description: 'Example Shop 2026-06-04',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 1),
		});
		expect(categorize).toHaveBeenCalledTimes(2);
	});

	it('takes a waiting row out of the wait once its owner sets its category', async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 0, today());
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-07-01', '2026-07-02']);
		await waitFor(() => categorizationOf(agent), completedOrWaiting);
		expect(await waitingSummary(agent)).toEqual({waiting: 2, waitingUntil: addDays(today(), 1)});

		const rowId = (await listedRows(agent)).find(({description}) => description === 'Example Shop 2026-07-02')!.id;
		await agent.patch(`/bank-transactions/${rowId}/category`).send({category: 'GROCERIES'}).expect(200);

		expect(await categorizationOf(agent)).toEqual([
			{description: 'Example Shop 2026-07-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{
				description: 'Example Shop 2026-07-01',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: addDays(today(), 1),
			},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 1, waitingUntil: addDays(today(), 1)});
		expect(categorize).not.toHaveBeenCalled();
	});

	it('shows a categorized row whose re-check waits for the allowance with its category, not as waiting', async () => {
		const {id, agent} = await createOwner();
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-07-10']);
		await waitFor(() => categorizationOf(agent), completedOrWaiting);
		const rowId = (await listedRows(agent))[0].id;
		await useAllowance(id, 0, today());
		await transactions.update(rowId, {categoryStatus: 'PENDING', categoryWaitingUntil: addDays(today(), 1)});

		const [row] = await listedRows(agent);
		expect({category: row.category, categoryWaitingUntil: row.categoryWaitingUntil}).toEqual({
			category: 'SHOPPING',
			categoryWaitingUntil: null,
		});
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});
		expect(await waitingRows(agent)).toEqual([]);
	});

	it('sends rows an operator re-run marks without using the allowance, and clears the mark once categorized', async () => {
		const {agent} = await createOwner();
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-08-01', '2026-08-02', '2026-08-03']);
		await waitFor(() => categorizationOf(agent), allCompleted);
		const ids = (await listedRows(agent)).map(({id}) => id);
		categorize.mockClear();

		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		// apps/api/docs/ai-limits.md, "AI allowance": an operator re-runs categorized rows by marking them in the database.
		await transactions.update({id: In(ids)}, {categoryStatus: 'PENDING', categoryRerunAt: new Date()});
		await runJob(HOURLY_SWEEP);

		const rerun = await waitFor(
			() => transactions.find({where: {id: In(ids)}}),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);
		expect(rerun.map(({categoryRerunAt}) => categoryRerunAt)).toEqual([null, null, null]);
		expect(categorize).toHaveBeenCalledTimes(1);
		await importShopRows(agent, OTHER_EXAMPLE_IBAN, ['2026-08-04']);
		expect((await waitFor(() => categorizationOf(agent), completedOrWaiting))[0]).toEqual({
			description: 'Example Shop 2026-08-04',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 1),
		});
	});

	it('turns AI categorization off and takes the waiting dates off after Postgres cancelled the change once for a deadlock', async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 0, today());
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-09-01']);
		const [row] = await waitFor(() => listedRows(agent), completedOrWaiting);

		const saved = await deadlockOnce(
			{held: rowLock('bank_transactions', row.id), wanted: rowLock('accounts', id)},
			() => agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200),
		);

		expect(saved.body.aiCategorizationEnabled).toBe(false);
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});
	});

	it('takes the waiting date off waiting rows while their owner has AI categorization off, and puts them back in the wait once it is on', async () => {
		const {id, agent} = await createOwner();
		const other = await createOwner();
		await useAllowance(id, 0, today());
		await useAllowance(other.id, 0, today());
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-09-01', '2026-09-02']);
		await importShopRows(other.agent, OTHER_EXAMPLE_IBAN, ['2026-09-03']);
		await waitFor(() => categorizationOf(agent), completedOrWaiting);
		await waitFor(() => categorizationOf(other.agent), completedOrWaiting);

		await agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);

		expect(await categorizationOf(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'PENDING', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'PENDING', categoryWaitingUntil: null},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});
		expect(await categorizationOf(other.agent)).toEqual([
			{
				description: 'Example Shop 2026-09-03',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: addDays(today(), 1),
			},
		]);

		await runJob(HOURLY_SWEEP);
		expect(await categorizationOf(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'SKIPPED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'SKIPPED', categoryWaitingUntil: null},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});

		await agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);
		await runStartUpSweep();
		const tomorrow = addDays(today(), 1);
		expect(await categorizationOf(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'SKIPPED', categoryWaitingUntil: tomorrow},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'SKIPPED', categoryWaitingUntil: tomorrow},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 2, waitingUntil: tomorrow});
		expect(categorize).not.toHaveBeenCalled();
	});

	it('categorizes only the newest rows a queued job still has allowance for, and lets the rest wait', async () => {
		const {id, agent} = await createOwner();
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

		await queue.pause();
		try {
			await importShopRows(agent, EXAMPLE_IBAN, ['2026-11-01', '2026-11-02', '2026-11-03']);
			await useAllowance(id, 1, today());
		} finally {
			await queue.resume();
		}

		expect(await waitFor(() => categorizationOf(agent), completedOrWaiting)).toEqual([
			{description: 'Example Shop 2026-11-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{
				description: 'Example Shop 2026-11-02',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: addDays(today(), 1),
			},
			{
				description: 'Example Shop 2026-11-01',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: addDays(today(), 1),
			},
		]);
	});

	it('gives back the allowance of only the row whose answer could not be saved, and fails the job for a retry', async () => {
		const {agent} = await createOwner();
		await withoutSending(() => importShopRows(agent, EXAMPLE_IBAN, ['2026-10-01', '2026-10-02']));
		const [saved, unsaved] = (await listedRows(agent)).map(({id}) => id);
		const dataSource = app.get(DataSource);
		let releaseSaved = async () => {};
		const answer = categorize.getMockImplementation()!;
		categorize.mockImplementationOnce(async (...call) => {
			releaseSaved = await holdRow(dataSource, 'bank_transactions', saved);
			return answer(...call);
		});
		aroundQuery('"categoryModel" =', {
			parameter: unsaved,
			before: async () => {
				throw new Error('Synthetic connection loss');
			},
		});

		const job = runJob({...categorizeJob([saved, unsaved]), attempts: 1}).then(
			() => 'completed',
			() => 'failed',
		);
		try {
			await waitForLocks(dataSource, 1);
		} finally {
			await releaseSaved();
		}

		expect(await job).toBe('failed');
		expect(categorize).toHaveBeenCalledTimes(1);
		expect(await storedRow(saved)).toMatchObject({category: 'SHOPPING', categoryStatus: 'COMPLETED'});
		expect(await storedRow(unsaved)).toMatchObject({category: null, categoryStatus: 'PROCESSING'});
		expect(await allowance(agent)).toEqual({left: 2, max: 3, dailyRefill: 2});
	});

	it("identifies a waiting row's merchant only once one of its rows is categorized", async () => {
		const {id, agent} = await createOwner();
		await useAllowance(id, 0, today());
		await importShopRows(agent, EXAMPLE_IBAN, ['2026-10-01']);
		await waitFor(() => categorizationOf(agent), completedOrWaiting);
		const [merchant] = await waitFor(
			() => merchants.findBy({accountId: id}),
			(found) => found.length === 1,
		);

		await runJob(identifyJob(merchant.id));

		expect(identify).not.toHaveBeenCalled();
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'PENDING'});

		now.mockImplementation(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
		await runJob(HOURLY_SWEEP);
		await waitFor(() => categorizationOf(agent), allCompleted);
		await runJob(identifyJob(merchant.id));

		expect(identify).toHaveBeenCalledTimes(1);
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'NONE'});
	});

	it("identifies no free account's merchant and checks no site for it while the free pool is used up, and does both in the next credit period", async () => {
		// apps/api/docs/ai-limits.md, "Free pool": free accounts share one pool per calendar month, so this test spends in a month of its own.
		now.mockImplementation(() => new Date('2025-12-15T12:00:00Z'));
		const {id, agent} = await createOwner();
		const logoQueue = app.get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE));
		await logoQueue.pause();
		let merchant: Merchant;
		try {
			await importShopRows(agent, EXAMPLE_IBAN, ['2026-12-01']);
			await waitFor(() => categorizationOf(agent), allCompleted);
			[merchant] = await waitFor(
				() => merchants.findBy({accountId: id}),
				(found) => found.length === 1,
			);
			const pool = String(app.get(ConfigurationService).get('AI_FREE_POOL_USD'));
			await app
				.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord))
				.insert(modelSpend(id, pool, new Date('2025-12-15T12:00:00Z')));
		} finally {
			await logoQueue.resume();
		}

		await runJob(identifyJob(merchant.id));

		expect(identify).not.toHaveBeenCalled();
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'PENDING'});

		now.mockImplementation(() => new Date('2026-01-01T12:00:00Z'));
		await runJob(identifyJob(merchant.id));

		expect(identify).toHaveBeenCalledTimes(1);
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'NONE'});

		const logo = await app
			.get<Repository<MerchantLogo>>(getRepositoryToken(MerchantLogo))
			.save({domain: 'shop.example.test', status: 'READY', siteTextVersion: 'read'});
		await merchants.update(merchant.id, {
			status: 'IDENTIFIED',
			brand: 'Example Shop',
			domain: logo.domain,
			logoId: logo.id,
		});
		const checkJob: JobRef = {
			queue: MERCHANT_LOGO_QUEUE,
			job: CHECK_MERCHANT_SITES_JOB,
			data: {accountId: id},
		};
		now.mockImplementation(() => new Date('2025-12-15T12:00:00Z'));
		await runJob(checkJob);

		expect(checkSites).not.toHaveBeenCalled();

		now.mockImplementation(() => new Date('2026-01-01T12:00:00Z'));
		await runJob(checkJob);

		expect(checkSites).toHaveBeenCalledTimes(1);
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({siteVerdict: 'SAME'});
	});
});
