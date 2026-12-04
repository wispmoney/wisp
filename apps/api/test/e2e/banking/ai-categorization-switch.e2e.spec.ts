import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {BANK_TRANSACTION_CATEGORIZATION_QUEUE, CATEGORIZE_BANK_TRANSACTIONS_JOB} from '@core/queue/queue.constants';
import {BankTransactionCategorizationUnavailableError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {BankTransactionCategorizationResult} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableAiCategorizationE2e, enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableFileImportE2e();

const AI_CATEGORY = 'EATING_OUT' as const;
let unavailable = false;

const categorizeSpy = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize')
	.mockImplementation(async (transactions): Promise<readonly BankTransactionCategorizationResult[]> => {
		if (unavailable) throw new BankTransactionCategorizationUnavailableError();
		return transactions.map(({correlationId}) => ({
			correlationId,
			category: AI_CATEGORY,
			confidence: 0.875,
			provider: 'claude-api',
			model: 'test-model',
		}));
	});

// Its own file, so the database holds no other test's waiting rows for a start's sweep to send.
describe('AI categorization switch', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let httpServer: Server;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
	});

	afterAll(() => categorizeSpy.mockRestore());

	it('with AI categorization off, skips waiting and imported rows into To check without a model call, and sends only that owner’s skipped rows once it is turned back on', async () => {
		const {agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const account = await agent.get('/accounts/me').expect(200);
		expect(account.body.aiCategorizationEnabled).toBe(true);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		const importFile = (entries: StatementEntries) => importStatement(agent, EXAMPLE_IBAN, entries);
		const rowsToCheck = async () =>
			(await agent.get('/bank-transactions?filter[needsAttention]=true').expect(200)).body
				.transactions as BankTransactionResponse[];

		// Imported with AI on while the model is unavailable: the job waits a minute to retry.
		unavailable = true;
		await importFile([
			{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-10-05', info: 'Example Bakery'},
			{amount: '30.00', indicator: 'DBIT', bookingDate: '2026-10-06', info: 'Example Garage'},
		]);
		const imported = (await agent.get('/bank-transactions').expect(200)).body
			.transactions as BankTransactionResponse[];
		const [retry] = await waitFor(
			async () =>
				(await queue.getJobs(['delayed'])).filter(
					({name, data}) =>
						name === CATEGORIZE_BANK_TRANSACTIONS_JOB &&
						(data as {transactionIds: string[]}).transactionIds.includes(imported[0].id),
				),
			(jobs) => jobs.length === 1,
		);
		expect(categorizeSpy).toHaveBeenCalledTimes(1);

		const switched = await agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		expect(switched.body.aiCategorizationEnabled).toBe(false);
		unavailable = false;
		categorizeSpy.mockClear();
		// Stands in for the minute passing: the retry finds the switch off and sends nothing.
		await retry.promote();
		await waitFor(
			() => agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.needsAttention === 2,
		);

		await importFile([{amount: '8.10', indicator: 'DBIT', bookingDate: '2026-10-07', info: 'Example Kiosk'}]);
		const counts = await waitFor(
			() => agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.needsAttention === 3,
		);
		expect(counts.body).toMatchObject({categorizing: 0, needsAttention: 3});
		expect((await rowsToCheck()).map(({category, categoryStatus}) => ({category, categoryStatus}))).toEqual(
			Array(3).fill({category: null, categoryStatus: 'SKIPPED'}),
		);
		expect(categorizeSpy).not.toHaveBeenCalled();
		const stored = await app.get(DataSource).query(`SELECT "categoryLastError" FROM "bank_transactions"`);
		expect(stored).toEqual(Array(3).fill({categoryLastError: null}));

		const scheduler = app.get(CategorizationScheduler);
		// xmin changes on every write to a row, so an unchanged xmin proves the sweep left the rows alone.
		const rowVersions = () =>
			app.get(DataSource).query(`SELECT "id", xmin::text FROM "bank_transactions" ORDER BY "id"`) as Promise<
				unknown[]
			>;
		const versions = await rowVersions();
		await scheduler.reconcilePendingTransactions();
		expect(await rowVersions()).toEqual(versions);
		expect(await queue.getJobCounts('waiting', 'active', 'delayed')).toEqual({waiting: 0, active: 0, delayed: 0});

		// The other owner's switch is on while their row is still skipped, as after a save whose send failed.
		const other = await ownerWithSkippedRow(OTHER_EXAMPLE_IBAN, 'Example Cafe');
		await turnOnWithoutSending(other.id);

		await agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);
		const categorized = await categorizedRows(agent);
		expect(categorized.map(({category, categoryStatus}) => ({category, categoryStatus}))).toEqual(
			Array(3).fill({category: AI_CATEGORY, categoryStatus: 'COMPLETED'}),
		);
		expect(categorizeSpy).toHaveBeenCalledTimes(1);
		expect(await statuses(other.agent)).toEqual(['SKIPPED']);
	});

	it('saving the switch unchanged sends nothing', async () => {
		const off = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Deli');
		const on = await ownerWithSkippedRow(OTHER_EXAMPLE_IBAN, 'Example Cafe');
		await turnOnWithoutSending(on.id);
		categorizeSpy.mockClear();

		await off.agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		await on.agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);

		// Turned on after both saves, so its rows are sent after anything those saves sent.
		const later = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Bakery');
		await later.agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);
		await categorizedRows(later.agent);
		expect(categorizeSpy).toHaveBeenCalledTimes(1);
		expect(await statuses(off.agent)).toEqual(['SKIPPED']);
		expect(await statuses(on.agent)).toEqual(['SKIPPED']);
	});

	it('the hourly sweep sends the skipped rows of an owner whose switch is on', async () => {
		const owner = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Deli');
		await turnOnWithoutSending(owner.id);

		await app.get(CategorizationScheduler).reconcilePendingTransactions({includeFailed: false});

		expect((await categorizedRows(owner.agent)).map(({category}) => category)).toEqual([AI_CATEGORY]);
	});

	async function ownerWithSkippedRow(iban: string, info: string) {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await owner.agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		await importStatement(owner.agent, iban, [
			{amount: '5.00', indicator: 'DBIT', bookingDate: '2026-10-08', info},
		]);
		await waitFor(
			() => owner.agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.needsAttention === 1,
		);
		return owner;
	}

	function turnOnWithoutSending(accountId: string) {
		return app
			.get(DataSource)
			.query(`UPDATE "accounts" SET "aiCategorizationEnabled" = true WHERE "id" = $1`, [accountId]);
	}
});

async function transactions(agent: TestAgent) {
	return (await agent.get('/bank-transactions').expect(200)).body.transactions as BankTransactionResponse[];
}

async function statuses(agent: TestAgent) {
	return (await transactions(agent)).map(({categoryStatus}) => categoryStatus);
}

function categorizedRows(agent: TestAgent) {
	return waitFor(
		() => transactions(agent),
		(rows) => rows.every(({categoryStatus}) => categoryStatus === 'COMPLETED'),
	);
}

type StatementEntries = Parameters<typeof camt053>[0][number]['entries'];

function importStatement(agent: TestAgent, iban: string, entries: StatementEntries) {
	return agent
		.post('/bank-imports')
		.set('Origin', 'http://localhost:5173')
		.attach('files', Buffer.from(camt053([{iban, entries}])), 'upload-0.bin')
		.expect(201);
}
