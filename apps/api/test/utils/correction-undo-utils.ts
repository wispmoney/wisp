import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import type {TestBankTransactionInput} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {DataSource} from 'typeorm';

import {lockReportingCurrencyForChange} from '@modules/banking/amount-conversion/reporting-currency';
import type {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankTransactionCategorizationProviderError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
} from '@modules/banking/categorization/categorization-queue.constants';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {
	CORRECTION_UNDO_QUEUE,
	DELETE_OLD_CORRECTION_UNDOS_JOB,
} from '@modules/banking/corrections/correction-undo-queue.constants';

import {getApp} from '../setup/e2e.setup';
import {categorizeJob, withoutSending} from './ai-categorization';
import {bankRow, named} from './bank-rows';
import {bankingRepositories} from './banking-repositories';
import {runJob} from './job-utils';
import {storeNamedRows, storedRow} from './named-rows';
import {type TestOwner, createOwner} from './owner';
import {waitFor} from './wait-utils';

type Category = BankTransactionCategorizationResult['category'];

type SeededRow = {row: TestBankTransactionInput; modelAnswer?: Category; modelFails?: boolean};

type PausedCall = {id: string; category: Category; taken: boolean; start: () => void; finished: Promise<void>};

export const EXAMPLE_CAFE = named('Example Cafe');
export const EXAMPLE_SHOP = named('Example Shop');

export const undoPath = (undoId: string) => `/bank-transactions/undo/${undoId}`;

export function answeredRow(
	bookingDate: string,
	amount: string,
	{category = 'SHOPPING', ...overrides}: Partial<TestBankTransactionInput> & {category?: Category} = {},
): SeededRow {
	return {row: {amount, bookingDate, ...EXAMPLE_CAFE, ...overrides}, modelAnswer: category};
}

export function unansweredRow(bookingDate: string, amount: string): SeededRow {
	return {row: {amount, bookingDate, ...EXAMPLE_CAFE}};
}

export function failedRow(bookingDate: string, amount: string): SeededRow {
	return {row: {amount, bookingDate, ...EXAMPLE_CAFE}, modelFails: true};
}

export function chosenRow(bookingDate: string, amount: string, category: Category): SeededRow {
	return {row: bankRow(bookingDate, amount, {...EXAMPLE_CAFE, category, categorySource: 'MANUAL'})};
}

export function followingRow(
	bookingDate: string,
	amount: string,
	category: Category,
	overrides: Partial<TestBankTransactionInput> = {},
): SeededRow {
	return {row: bankRow(bookingDate, amount, {...EXAMPLE_CAFE, category, categorySource: 'HISTORY', ...overrides})};
}

export function mockCategorizationModel() {
	const answers = new Map<string, Category>();
	const pausedCalls: PausedCall[] = [];
	const openCalls: (() => void)[] = [];

	const categorize = jest
		.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize')
		.mockImplementation(async (inputs: readonly BankTransactionCategorizationInput[]) => {
			const paused = pausedCalls.find(
				({id, taken}) => !taken && inputs.some(({correlationId}) => correlationId === id),
			);
			if (paused) {
				paused.taken = true;
				paused.start();
				await paused.finished;
			}
			return inputs.map(({correlationId}) => ({
				correlationId,
				category: paused?.id === correlationId ? paused.category : (answers.get(correlationId) ?? 'GROCERIES'),
				confidence: 0.75,
				provider: 'claude-api' as const,
				model: 'test-model',
				...(answers.has(correlationId) && {
					suggestions: ['GROCERIES' as const, 'EATING_OUT' as const],
					searchTrace: {
						queries: ['example cafe'],
						sourceDomains: ['example.test'],
						evidenceType: 'PURCHASE_CONTEXT' as const,
					},
				}),
			}));
		});

	function pauseCallFor(id: string, category: Category) {
		let start!: () => void;
		const calling = new Promise<void>((resolve) => (start = resolve));
		let finish!: () => void;
		const finished = new Promise<void>((resolve) => (finish = resolve));
		openCalls.push(finish);
		pausedCalls.push({id, category, taken: false, start, finished});
		return {calling, finish};
	}

	async function seed<Name extends string>(rows: Record<Name, SeededRow>, seedOwner?: TestOwner) {
		const names = Object.keys(rows) as Name[];
		const owner = seedOwner ?? (await createOwner());
		const {connectionId, bankAccountId, ids} = await withoutSending(() =>
			storeNamedRows(
				owner.agent,
				Object.fromEntries(names.map((name) => [name, rows[name].row])) as Record<
					Name,
					TestBankTransactionInput
				>,
			),
		);
		const answered = names.filter((name) => rows[name].modelAnswer);
		for (const name of answered) answers.set(ids[name], rows[name].modelAnswer!);
		if (answered.length > 0) await runJob(categorizeJob(answered.map((name) => ids[name])));
		answers.clear();
		const failed = names.filter((name) => rows[name].modelFails);
		if (failed.length > 0) {
			categorize.mockRejectedValueOnce(new BankTransactionCategorizationProviderError('Example failure', false));
			await runJob(categorizeJob(failed.map((name) => ids[name])));
		}
		const read = (name: Name) => withoutUpdatedAt(ids[name]);
		const stored = async () =>
			Object.fromEntries(
				await Promise.all(names.map(async (name) => [name, await read(name)] as const)),
			) as Record<Name, Awaited<ReturnType<typeof read>>>;
		return {...owner, connectionId, bankAccountId, ids, read, stored};
	}

	function finishCalls(): void {
		for (const finish of openCalls.splice(0)) finish();
		pausedCalls.length = 0;
	}

	return {categorize, pauseCallFor, seed, finishCalls};
}

export type CategorizationModel = ReturnType<typeof mockCategorizationModel>;

export async function withoutUpdatedAt(id: string): Promise<Omit<BankTransaction, 'updatedAt'>> {
	const {updatedAt: _, ...row} = await storedRow(id);
	return row;
}

export async function recordedCorrection(undoId: string) {
	const [found] = await getApp()
		.get(DataSource)
		.query<Array<{rows: number; correction: unknown}>>(
			`SELECT undo."correction", (
				SELECT COUNT(*)::int FROM "correction_undo_rows" recorded WHERE recorded."undoId" = undo."id"
			) AS "rows" FROM "correction_undos" undo WHERE undo."id" = $1`,
			[undoId],
		);
	return found;
}

export async function repairFollowUps(): Promise<void> {
	await getApp().get(DataSource).query('DROP FUNCTION IF EXISTS fail_follow_up CASCADE');
}

/** Holds the lock a reporting-currency change takes, as one that is still running does. */
export async function holdReportingCurrencyChange(ownerId: string): Promise<() => Promise<void>> {
	const change = getApp().get(DataSource).createQueryRunner();
	await change.startTransaction();
	await lockReportingCurrencyForChange(change.manager, ownerId);
	return async () => {
		if (change.isReleased) return;
		await change.commitTransaction();
		await change.release();
	};
}

export function deleteOldCorrections(): Promise<void> {
	return runJob({queue: CORRECTION_UNDO_QUEUE, job: DELETE_OLD_CORRECTION_UNDOS_JOB});
}

export async function deleteRow(id: string): Promise<void> {
	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": only a sync that finds a row gone deletes it, and no owner action does.
	await bankingRepositories().transactionRows.delete(id);
}

/** Makes the database refuse the row's follow-up until `repairFollowUps` or a retry, so the save queues it as a job. */
export async function refuseFollowUpOf(id: string) {
	const dataSource = getApp().get(DataSource);
	await dataSource.query(`CREATE FUNCTION fail_follow_up() RETURNS trigger LANGUAGE plpgsql AS
		$$ BEGIN RAISE EXCEPTION 'follow-up refused'; END $$`);
	await dataSource.query(`CREATE TRIGGER fail_follow_up BEFORE UPDATE ON "bank_transactions" FOR EACH ROW
		WHEN (NEW."id" = '${id}' AND NEW."categorySource" = 'HISTORY') EXECUTE FUNCTION fail_follow_up()`);
	const queue = getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

	async function startRetry(): Promise<string> {
		const [job] = await waitFor(
			async () =>
				(await queue.getJobs(['delayed'])).filter(
					(found) => found?.name === APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
				),
			(jobs) => jobs.length === 1,
		);
		await repairFollowUps();
		await job.promote();
		return job.id!;
	}

	async function retry(): Promise<void> {
		const jobId = await startRetry();
		await waitFor(
			() => queue.getJob(jobId),
			(job) => job === undefined,
		);
	}

	return {startRetry, retry};
}
