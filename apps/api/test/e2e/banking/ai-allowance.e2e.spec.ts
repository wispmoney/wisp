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
import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
	MerchantIdentificationInput,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {MERCHANT_LOGO_QUEUE} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	enableMerchantLogosE2e,
	getApp,
	limitAiAllowancesE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {waitFor} from '../../utils/wait-utils';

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

type Row = Pick<BankTransactionResponse, 'description' | 'categoryStatus' | 'categoryWaitingUntil'>;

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
		now.mockImplementation(() => new Date());
	});

	afterAll(() => jest.restoreAllMocks());

	const today = () => dateInAppTimeZone(new Date());

	async function importRows(agent: TestAgent, iban: string, days: readonly string[]): Promise<void> {
		const entries = days.map((day) => ({
			amount: '10.00',
			indicator: 'DBIT' as const,
			bookingDate: day,
			info: `Example Shop ${day}`,
		}));
		await agent
			.post('/bank-imports')
			.attach('files', Buffer.from(camt053([{iban, entries}])), 'statement.xml')
			.expect(201);
	}

	async function rows(agent: TestAgent): Promise<Row[]> {
		const body = (await agent.get('/bank-transactions').expect(200)).body as {
			transactions: BankTransactionResponse[];
		};
		return body.transactions
			.map(({description, categoryStatus, categoryWaitingUntil}) => ({
				description,
				categoryStatus,
				categoryWaitingUntil,
			}))
			.sort((first, second) => (second.description ?? '').localeCompare(first.description ?? ''));
	}

	const settled = (found: Row[]) =>
		found.every(({categoryStatus, categoryWaitingUntil}) => categoryStatus === 'COMPLETED' || categoryWaitingUntil);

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

	async function waitForCategorizationQueueToClear(): Promise<void> {
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		await waitFor(
			() => queue.getJobCounts('active', 'waiting', 'prioritized', 'delayed'),
			(counts) => Object.values(counts).every((count) => count === 0),
		);
	}

	it('categorizes the newest rows of an import within the allowance and lets the rest wait for the daily refill, newest first', async () => {
		const {agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const days = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];
		expect(await allowance(agent)).toEqual({left: 3, max: 3, dailyRefill: 2});

		await importRows(agent, 'NL91ABNA0417164300', days);

		const tomorrow = addDays(today(), 1);
		const dayAfter = addDays(today(), 2);
		expect(await waitFor(() => rows(agent), settled)).toEqual([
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
		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});

		expect(
			await waitFor(
				() => rows(agent),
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

	async function rowIds(agent: TestAgent): Promise<Map<string, string>> {
		const body = (await agent.get('/bank-transactions').expect(200)).body as {
			transactions: BankTransactionResponse[];
		};
		return new Map(body.transactions.map(({description, id}) => [description ?? '', id]));
	}

	it('categorizes a bank imported later from the allowance refilled since it was used', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 0, addDays(today(), -2));
		expect(await allowance(agent)).toEqual({left: 3, max: 3, dailyRefill: 2});

		await importRows(agent, 'DE89370400440532013000', ['2026-04-01', '2026-04-02', '2026-04-03']);

		expect(await waitFor(() => rows(agent), settled)).toEqual([
			{description: 'Example Shop 2026-04-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-04-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-04-01', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
		]);
	});

	it('gives an account with bank sync the subscriber allowance', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await accounts.update(id, {bankSyncEnabled: true});
		expect(await allowance(agent)).toEqual({left: 6, max: 6, dailyRefill: 4});
		const days = ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05', '2026-05-06', '2026-05-07'];

		await importRows(agent, 'NL91ABNA0417164300', days);

		const found = await waitFor(() => rows(agent), settled);
		expect(found.filter(({categoryStatus}) => categoryStatus === 'COMPLETED')).toHaveLength(6);
		expect(found.at(-1)).toEqual({
			description: 'Example Shop 2026-05-01',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 1),
		});
	});

	it('keeps what a free account had refilled when it gets bank sync, and refills at the subscriber rate from then on', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 0, addDays(today(), -1));

		await app.get(BankSyncCapabilityService).setBankSync(id, true);
		await importRows(agent, 'NL91ABNA0417164300', ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04']);

		const found = await waitFor(() => rows(agent), settled);
		expect(found.map(({categoryStatus}) => categoryStatus)).toEqual([
			'COMPLETED',
			'COMPLETED',
			'PENDING',
			'PENDING',
		]);
		expect(found.at(-1)?.categoryWaitingUntil).toBe(addDays(today(), 1));
	});

	it('takes no units for a failed model call, and one for each row when its retry lands', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 2, today());
		categorize.mockRejectedValueOnce(new BankTransactionCategorizationProviderError('Synthetic failure', false));

		await importRows(agent, 'NL91ABNA0417164300', ['2026-06-01', '2026-06-02']);
		await waitFor(
			() => rows(agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'FAILED'),
		);
		expect(await allowance(agent)).toEqual({left: 2, max: 3, dailyRefill: 2});
		await waitForCategorizationQueueToClear();
		await app.get(CategorizationScheduler).reconcilePendingTransactions();
		await waitFor(
			() => rows(agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);

		await importRows(agent, 'DE89370400440532013000', ['2026-06-04']);
		expect((await waitFor(() => rows(agent), settled))[0]).toEqual({
			description: 'Example Shop 2026-06-04',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 1),
		});
		expect(categorize).toHaveBeenCalledTimes(2);
	});

	it('takes a waiting row out of the wait once its owner sets its category', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 0, today());
		await importRows(agent, 'NL91ABNA0417164300', ['2026-07-01', '2026-07-02']);
		await waitFor(() => rows(agent), settled);
		expect(await waitingSummary(agent)).toEqual({waiting: 2, waitingUntil: addDays(today(), 1)});

		const rowId = (await rowIds(agent)).get('Example Shop 2026-07-02')!;
		await agent.patch(`/bank-transactions/${rowId}/category`).send({category: 'GROCERIES'}).expect(200);

		expect(await rows(agent)).toEqual([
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
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await importRows(agent, 'NL91ABNA0417164300', ['2026-07-10']);
		await waitFor(() => rows(agent), settled);
		const rowId = (await rowIds(agent)).get('Example Shop 2026-07-10')!;
		await useAllowance(id, 0, today());
		await transactions.update(rowId, {categoryStatus: 'PENDING', categoryWaitingUntil: addDays(today(), 1)});

		const [row] = (await agent.get('/bank-transactions').expect(200)).body
			.transactions as BankTransactionResponse[];
		expect({category: row.category, categoryWaitingUntil: row.categoryWaitingUntil}).toEqual({
			category: 'SHOPPING',
			categoryWaitingUntil: null,
		});
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});
		expect(await waitingRows(agent)).toEqual([]);
	});

	it('sends rows an operator re-run marks without using the allowance, and clears the mark once categorized', async () => {
		const {agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await importRows(agent, 'NL91ABNA0417164300', ['2026-08-01', '2026-08-02', '2026-08-03']);
		await waitFor(
			() => rows(agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);
		const ids = [...(await rowIds(agent)).values()];
		categorize.mockClear();

		await waitForCategorizationQueueToClear();
		await app.get(DataSource).query(
			`UPDATE "bank_transactions" SET "categoryStatus" = 'PENDING', "categoryRerunAt" = now()
			WHERE "id" = ANY($1::uuid[]) AND "categoryStatus" = 'COMPLETED' AND "categorySource" = 'AI'`,
			[ids],
		);
		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});

		const rerun = await waitFor(
			() => transactions.find({where: {id: In(ids)}}),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);
		expect(rerun.map(({categoryRerunAt}) => categoryRerunAt)).toEqual([null, null, null]);
		expect(categorize).toHaveBeenCalledTimes(1);
		await importRows(agent, 'DE89370400440532013000', ['2026-08-04']);
		expect((await waitFor(() => rows(agent), settled))[0]).toEqual({
			description: 'Example Shop 2026-08-04',
			categoryStatus: 'PENDING',
			categoryWaitingUntil: addDays(today(), 1),
		});
	});

	it('takes the waiting date off waiting rows while their owner has AI categorization off, and puts them back in the wait once it is on', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const other = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 0, today());
		await useAllowance(other.id, 0, today());
		await importRows(agent, 'NL91ABNA0417164300', ['2026-09-01', '2026-09-02']);
		await importRows(other.agent, 'DE89370400440532013000', ['2026-09-03']);
		await waitFor(() => rows(agent), settled);
		await waitFor(() => rows(other.agent), settled);

		await agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);

		expect(await rows(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'PENDING', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'PENDING', categoryWaitingUntil: null},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});
		expect(await rows(other.agent)).toEqual([
			{
				description: 'Example Shop 2026-09-03',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: addDays(today(), 1),
			},
		]);

		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});
		expect(await rows(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'SKIPPED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'SKIPPED', categoryWaitingUntil: null},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 0, waitingUntil: null});

		await agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);
		await app.get(CategorizationScheduler).reconcilePendingTransactions();
		const tomorrow = addDays(today(), 1);
		expect(await rows(agent)).toEqual([
			{description: 'Example Shop 2026-09-02', categoryStatus: 'SKIPPED', categoryWaitingUntil: tomorrow},
			{description: 'Example Shop 2026-09-01', categoryStatus: 'SKIPPED', categoryWaitingUntil: tomorrow},
		]);
		expect(await waitingSummary(agent)).toEqual({waiting: 2, waitingUntil: tomorrow});
		expect(categorize).not.toHaveBeenCalled();
	});

	it('categorizes only the newest rows a queued job still has allowance for, and lets the rest wait', async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

		await queue.pause();
		try {
			await importRows(agent, 'NL91ABNA0417164300', ['2026-11-01', '2026-11-02', '2026-11-03']);
			await useAllowance(id, 1, today());
		} finally {
			await queue.resume();
		}

		expect(await waitFor(() => rows(agent), settled)).toEqual([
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

	it("identifies a waiting row's merchant only once one of its rows is categorized", async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await useAllowance(id, 0, today());
		await importRows(agent, 'NL91ABNA0417164300', ['2026-10-01']);
		await waitFor(() => rows(agent), settled);
		const [merchant] = await waitFor(
			() => merchants.findBy({accountId: id}),
			(found) => found.length === 1,
		);

		await app.get(MerchantLogoService).identifyMerchants([merchant.id]);

		expect(identify).not.toHaveBeenCalled();
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'PENDING'});

		now.mockImplementation(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});
		await waitFor(
			() => rows(agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
		);
		await app.get(MerchantLogoService).identifyMerchants([merchant.id]);

		expect(identify).toHaveBeenCalledTimes(1);
		expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'NONE'});
	});

	it("identifies no free account's merchant while the free pool is used up, and identifies it in the next credit period", async () => {
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const usageRecords = app.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord));
		const logoQueue = app.get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE));
		await logoQueue.pause();
		try {
			await importRows(agent, 'NL91ABNA0417164300', ['2026-12-01']);
			await waitFor(
				() => rows(agent),
				(found) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
			);
			const [merchant] = await waitFor(
				() => merchants.findBy({accountId: id}),
				(found) => found.length === 1,
			);
			await usageRecords.insert({
				accountId: id,
				kind: 'CATEGORIZE',
				model: 'claude-haiku-5-5',
				inputTokens: 0,
				cacheReadTokens: 0,
				cacheWriteTokens: 0,
				outputTokens: 0,
				searches: 0,
				costUsd: String(app.get(ConfigurationService).get('AI_FREE_POOL_USD')),
			});

			await app.get(MerchantLogoService).identifyMerchants([merchant.id]);

			expect(identify).not.toHaveBeenCalled();
			expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'PENDING'});

			const nextMonth = new Date(`${today().slice(0, 8)}01T12:00:00Z`);
			nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
			now.mockImplementation(() => nextMonth);
			await app.get(MerchantLogoService).identifyMerchants([merchant.id]);

			expect(identify).toHaveBeenCalledTimes(1);
			expect(await merchants.findOneByOrFail({id: merchant.id})).toMatchObject({status: 'NONE'});
		} finally {
			await usageRecords.clear();
			await logoQueue.resume();
		}
	});
});
