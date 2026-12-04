import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@core/queue/queue.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableAiCategorizationE2e,
	getApp,
	limitAiAllowancesE2e,
	limitAiFreePoolE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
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

type Row = Pick<BankTransactionResponse, 'description' | 'categoryStatus' | 'categoryWaitingUntil'>;

function nextMonthStart(day: string): string {
	const [year, month] = day.split('-').map(Number);
	return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

describe('Free AI pool', () => {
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

	beforeEach(async () => {
		categorize.mockClear();
		now.mockImplementation(() => new Date());
		await usageRecords.clear();
	});

	afterAll(() => jest.restoreAllMocks());

	const today = () => dateInAppTimeZone(new Date());

	/** Model calls made this month for an account on `plan`, or for one deleted since, as the usage record holds them. */
	async function recordSpend(costUsd: string, plan: 'free' | 'subscriber' | 'deleted' = 'free'): Promise<void> {
		let accountId: string | null = null;
		if (plan !== 'deleted') {
			({id: accountId} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL));
			await accounts.update(accountId, {bankSyncEnabled: plan === 'subscriber'});
		}
		await usageRecords.insert({
			accountId,
			kind: 'CATEGORIZE',
			model: 'claude-haiku-5-5',
			inputTokens: 0,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			outputTokens: 0,
			searches: 0,
			costUsd,
		});
	}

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
	const completed = (found: Row[]) => found.every(({categoryStatus}) => categoryStatus === 'COMPLETED');

	it("categorizes each free account's newest rows and lets older history wait for the next credit period once free spend passes the history stop", async () => {
		await recordSpend('0.50');
		await recordSpend('0.45', 'deleted');
		await recordSpend('0.50', 'subscriber');
		const first = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const second = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		await importRows(first.agent, 'NL91ABNA0417164300', ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
		await importRows(second.agent, 'DE89370400440532013000', ['2026-02-01', '2026-02-02', '2026-02-03']);

		const reset = nextMonthStart(today());
		expect(await waitFor(() => rows(first.agent), settled)).toEqual([
			{description: 'Example Shop 2026-01-04', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-01-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-01-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
		expect(await waitFor(() => rows(second.agent), settled)).toEqual([
			{description: 'Example Shop 2026-02-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-02-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-02-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);

		// A row from another bank is among the account's newest, so it is categorized while the older history keeps waiting.
		await importRows(first.agent, 'GB82WEST12345698765432', ['2026-01-05']);
		expect(
			await waitFor(
				() => rows(first.agent),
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
		// A row whose model call failed before the pool filled; the next start's retry finds the pool used up.
		const failed = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		categorize.mockRejectedValueOnce(new BankTransactionCategorizationProviderError('Synthetic failure', false));
		await importRows(failed.agent, 'GB82WEST12345698765432', ['2026-02-15']);
		await waitFor(
			() => rows(failed.agent),
			(found) => found.every(({categoryStatus}) => categoryStatus === 'FAILED'),
		);
		await recordSpend('1.00');
		await app.get(CategorizationScheduler).reconcilePendingTransactions();
		const first = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const second = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const subscriber = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await accounts.update(subscriber.id, {bankSyncEnabled: true});

		await importRows(first.agent, 'NL91ABNA0417164300', ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04']);
		await importRows(second.agent, 'DE89370400440532013000', ['2026-04-01', '2026-04-02']);
		await importRows(subscriber.agent, 'NL91ABNA0417164300', ['2026-05-01', '2026-05-02', '2026-05-03']);

		const reset = nextMonthStart(today());
		expect(
			(await waitFor(() => rows(first.agent), settled)).map(({categoryWaitingUntil}) => categoryWaitingUntil),
		).toEqual([reset, reset, reset, reset]);
		expect(
			(await waitFor(() => rows(second.agent), settled)).map(({categoryWaitingUntil}) => categoryWaitingUntil),
		).toEqual([reset, reset]);
		expect(completed(await waitFor(() => rows(subscriber.agent), settled))).toBe(true);
		expect(await waitFor(() => rows(failed.agent), settled)).toEqual([
			{description: 'Example Shop 2026-02-15', categoryStatus: 'FAILED', categoryWaitingUntil: reset},
		]);

		// On the 1st the hourly sweep finds the new credit period and sends the waiting rows.
		categorize.mockClear();
		now.mockImplementation(() => new Date(`${reset}T12:00:00+01:00`));
		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});

		expect(await waitFor(() => rows(first.agent), completed)).toHaveLength(4);
		expect(await waitFor(() => rows(second.agent), completed)).toHaveLength(2);
		expect(await waitFor(() => rows(failed.agent), completed)).toHaveLength(1);
	});

	it("sends each account's newest rows before older history queued earlier", async () => {
		const first = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const second = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

		// The worker is busy while both imports are queued.
		await queue.pause();
		try {
			await importRows(first.agent, 'NL91ABNA0417164300', [
				'2026-08-01',
				'2026-08-02',
				'2026-08-03',
				'2026-08-04',
			]);
			await importRows(second.agent, 'DE89370400440532013000', ['2026-09-01', '2026-09-02']);
		} finally {
			await queue.resume();
		}

		await waitFor(() => rows(first.agent), completed);
		await waitFor(() => rows(second.agent), completed);
		expect(categorize.mock.calls.map(([inputs]) => inputs.map(({bookingDate}) => bookingDate).sort())).toEqual([
			['2026-08-03', '2026-08-04'],
			['2026-09-01', '2026-09-02'],
			['2026-08-01', '2026-08-02'],
		]);
	});

	it('lets rows an operator re-run marks wait for the next credit period once free spend reaches the pool', async () => {
		const {agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await importRows(agent, 'NL91ABNA0417164300', ['2026-10-01', '2026-10-02']);
		await waitFor(() => rows(agent), completed);
		await recordSpend('1.00');
		categorize.mockClear();

		// The operator's re-run write from docs/ai-limits.md; the hourly sweep sends the rows.
		await app.get(DataSource).query(
			`UPDATE "bank_transactions" SET "categoryStatus" = 'PENDING', "categoryRerunAt" = now()
			WHERE "description" LIKE 'Example Shop 2026-10-%' AND "categoryStatus" = 'COMPLETED' AND "categorySource" = 'AI'`,
		);
		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});

		// Re-run rows keep their category, so the list shows no waiting date for them; the stored one is read here.
		const reset = nextMonthStart(today());
		const stored = () =>
			app.get(DataSource).query<Row[]>(
				`SELECT "description", "categoryStatus", to_char("categoryWaitingUntil", 'YYYY-MM-DD') AS "categoryWaitingUntil"
				FROM "bank_transactions" WHERE "description" LIKE 'Example Shop 2026-10-%' ORDER BY "description" DESC`,
			);
		expect(await waitFor(stored, settled)).toEqual([
			{description: 'Example Shop 2026-10-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-10-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
		expect(categorize).not.toHaveBeenCalled();
	});

	it("lets a free row past the pool wait until the later of the pool's reset and its allowance's refill", async () => {
		await recordSpend('1.00');
		const lastOfMonth = new Date(`${today().slice(0, 8)}01T12:00:00+01:00`);
		lastOfMonth.setUTCMonth(lastOfMonth.getUTCMonth() + 1, 0);
		const {id, agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await accounts.update(id, {aiAllowanceBalance: 1, aiAllowanceUpdatedOn: dateInAppTimeZone(lastOfMonth)});
		now.mockImplementation(() => lastOfMonth);

		await importRows(agent, 'NL91ABNA0417164300', ['2026-06-01', '2026-06-02', '2026-06-03']);

		// The newest row fits the allowance but waits for the pool's reset on the 1st; the daily refill of one row
		// reaches the next on the 1st and the oldest a day later.
		const reset = nextMonthStart(dateInAppTimeZone(lastOfMonth));
		expect(await waitFor(() => rows(agent), settled)).toEqual([
			{description: 'Example Shop 2026-06-03', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{description: 'Example Shop 2026-06-02', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
			{
				description: 'Example Shop 2026-06-01',
				categoryStatus: 'PENDING',
				categoryWaitingUntil: `${reset.slice(0, 8)}02`,
			},
		]);
	});

	it("categorizes only the newest rows of a queued free account's job once free spend passes the history stop, and lets the rest wait", async () => {
		const {agent} = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

		// The job is queued while the pool has room; other free accounts use it before the job runs.
		await queue.pause();
		try {
			await importRows(agent, 'NL91ABNA0417164300', ['2026-07-01', '2026-07-02', '2026-07-03']);
			await recordSpend('0.95');
		} finally {
			await queue.resume();
		}

		const reset = nextMonthStart(today());
		expect(await waitFor(() => rows(agent), settled)).toEqual([
			{description: 'Example Shop 2026-07-03', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-07-02', categoryStatus: 'COMPLETED', categoryWaitingUntil: null},
			{description: 'Example Shop 2026-07-01', categoryStatus: 'PENDING', categoryWaitingUntil: reset},
		]);
	});
});
