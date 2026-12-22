import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In} from 'typeorm';

import {BankTransactionCategorizationUnavailableError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {BankTransactionCategorizationResult} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableAiCategorizationE2e, enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {HOURLY_SWEEP, allCompleted, importEntries, listedRows, runStartUpSweep} from '../../utils/ai-categorization';
import {rowVersions} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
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

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a sweep test runs in its own spec file.
describe('AI categorization switch', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;

	beforeAll(() => {
		app = getApp();
	});

	afterAll(() => categorizeSpy.mockRestore());

	it('with AI categorization off, leaves waiting and imported rows uncategorized without a model call, and sends only that owner’s skipped rows once it is turned back on', async () => {
		const {agent} = await createOwner();
		const account = await agent.get('/accounts/me').expect(200);
		expect(account.body.aiCategorizationEnabled).toBe(true);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		const rowsToCheck = async () =>
			(await agent.get('/bank-transactions?filter[uncategorized]=true').expect(200)).body
				.transactions as BankTransactionResponse[];

		unavailable = true;
		await importEntries(agent, EXAMPLE_IBAN, [
			{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-10-05', info: 'Example Bakery'},
			{amount: '30.00', indicator: 'DBIT', bookingDate: '2026-10-06', info: 'Example Garage'},
		]);
		const imported = await listedRows(agent);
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
		await retry.promote();
		await waitFor(
			() => agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.uncategorized === 2,
		);

		await importEntries(agent, EXAMPLE_IBAN, [
			{amount: '8.10', indicator: 'DBIT', bookingDate: '2026-10-07', info: 'Example Kiosk'},
		]);
		const counts = await waitFor(
			() => agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.uncategorized === 3,
		);
		expect(counts.body).toMatchObject({categorizing: 0, uncategorized: 3});
		expect((await rowsToCheck()).map(({category, categoryStatus}) => ({category, categoryStatus}))).toEqual(
			Array(3).fill({category: null, categoryStatus: 'SKIPPED'}),
		);
		expect(categorizeSpy).not.toHaveBeenCalled();
		const ids = (await listedRows(agent)).map(({id}) => id);
		const stored = await bankingRepositories().transactionRows.findBy({id: In(ids)});
		expect(stored.map(({categoryLastError}) => categoryLastError)).toEqual([null, null, null]);

		const versions = await rowVersions(ids);
		await runStartUpSweep();
		expect(await rowVersions(ids)).toEqual(versions);
		expect(await queue.getJobCounts('waiting', 'prioritized', 'active', 'delayed')).toEqual({
			waiting: 0,
			prioritized: 0,
			active: 0,
			delayed: 0,
		});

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

	it('saving the switch unchanged or turning it off sends nothing', async () => {
		const off = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Deli');
		const on = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Cafe');
		const turnedOff = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Bakery');
		const turnedOn = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Kiosk');
		await turnOnWithoutSending(on.id);
		await turnOnWithoutSending(turnedOff.id);
		categorizeSpy.mockClear();

		await off.agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		await on.agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);
		await turnedOff.agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		await turnedOn.agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(200);

		await categorizedRows(turnedOn.agent);
		expect(categorizeSpy).toHaveBeenCalledTimes(1);
		expect(await statuses(off.agent)).toEqual(['SKIPPED']);
		expect(await statuses(on.agent)).toEqual(['SKIPPED']);
		expect(await statuses(turnedOff.agent)).toEqual(['SKIPPED']);
	});

	it('the hourly sweep sends the skipped rows of an owner whose switch is on', async () => {
		const owner = await ownerWithSkippedRow(EXAMPLE_IBAN, 'Example Deli');
		await turnOnWithoutSending(owner.id);

		await runJob(HOURLY_SWEEP);

		expect((await categorizedRows(owner.agent)).map(({category}) => category)).toEqual([AI_CATEGORY]);
	});

	async function ownerWithSkippedRow(iban: string, info: string) {
		const owner = await createOwner();
		await owner.agent.patch('/accounts/me').send({aiCategorizationEnabled: false}).expect(200);
		await importEntries(owner.agent, iban, [{amount: '5.00', indicator: 'DBIT', bookingDate: '2026-10-08', info}]);
		await waitFor(
			() => owner.agent.get('/bank-transactions/review-counts'),
			(response) => response.status === 200 && response.body.uncategorized === 1,
		);
		return owner;
	}

	function turnOnWithoutSending(accountId: string) {
		return app
			.get(DataSource)
			.query(`UPDATE "accounts" SET "aiCategorizationEnabled" = true WHERE "id" = $1`, [accountId]);
	}
});

async function statuses(agent: TestAgent) {
	return (await listedRows(agent)).map(({categoryStatus}) => categoryStatus);
}

function categorizedRows(agent: TestAgent) {
	return waitFor(() => listedRows(agent), allCompleted);
}
