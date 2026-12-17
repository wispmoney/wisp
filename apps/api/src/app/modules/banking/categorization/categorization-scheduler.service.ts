import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnApplicationBootstrap} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {createHash} from 'node:crypto';
import {In, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
	CATEGORIZE_HISTORY_PRIORITY,
	CATEGORIZE_NEWEST_ROWS_PRIORITY,
	RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
} from '@core/queue/queue.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {BankTransaction} from '../bank-transaction.entity';
import {chunkArray, safeErrorName} from '../banking.utils';
import {BankTransactionCategorizationUnavailableError} from './bank-transaction-categorization.provider';
import {CLAIMABLE_CATEGORIZATION_STATUSES} from './bank-transaction-categorization.types';
import {
	aiCategorizationOffSql,
	claimableCondition,
	isModelCategorizable,
	modelCategorizableSql,
	skippedValues,
} from './category-fields';
import {AiLimitsService} from './limits/ai-limits.service';

export type BankTransactionCategorizationJobData = {
	transactionIds: string[];
};
export type ManualCategoryFollowUpJobData = {
	accountId: string;
	merchantKey: string;
	/** The rows the owner selected in the correction preview; only these may change. */
	transactionIds: string[];
	/** The correction's undo reference, when one was recorded: an undone correction changes nothing more. */
	undoId?: string;
};
export type BankTransactionCategorizationQueueData =
	BankTransactionCategorizationJobData | ManualCategoryFollowUpJobData | Record<string, never>;

const RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
// About 21 minutes of exponential backoff in total, enough to ride out a database or Redis restart.
const FOLLOW_UP_JOB_OPTIONS = {
	attempts: 8,
	backoff: {type: 'exponential', delay: 5_000},
	removeOnComplete: true,
	removeOnFail: {age: 7 * 86_400, count: 100},
} as const;
// PostgreSQL takes at most 65,535 bind parameters per query.
const ENQUEUE_LOOKUP_CHUNK_SIZE = 1_000;
// The queue connection retries forever while Redis is down, so an enqueue from a request must not hold it open.
const ENQUEUE_TIMEOUT_MS = 2_000;
/** Backoff type of categorize jobs, resolved by {@link categorizationRetryDelay} in the worker. */
export const CATEGORIZATION_RETRY_BACKOFF_TYPE = 'categorization-retry';
// An API refusal (rate limit, overload, credit balance, key) or an unreachable API usually clears within minutes.
const UNAVAILABLE_RETRY_DELAYS_MS = [60_000, 120_000, 300_000, 600_000, 1_200_000] as const;
const ORDINARY_RETRY_ATTEMPTS = 3;
const ORDINARY_RETRY_BASE_DELAY_MS = 1_000;
const CATEGORIZE_JOB_OPTIONS = {
	attempts: UNAVAILABLE_RETRY_DELAYS_MS.length + 1,
	backoff: {type: CATEGORIZATION_RETRY_BACKOFF_TYPE},
	removeOnFail: true,
} as const;

/**
 * Unavailable routes are retried over about 38 minutes, leaving the rows PENDING in between and for the hourly sweep
 * afterwards; other failures get two quick retries.
 */
export function categorizationRetryDelay(attemptsMade: number, error: unknown): number {
	if (error instanceof BankTransactionCategorizationUnavailableError)
		return UNAVAILABLE_RETRY_DELAYS_MS[attemptsMade - 1] ?? -1;
	if (attemptsMade >= ORDINARY_RETRY_ATTEMPTS) return -1;
	return ORDINARY_RETRY_BASE_DELAY_MS * 2 ** (attemptsMade - 1);
}

@Injectable()
export class CategorizationScheduler implements OnApplicationBootstrap {
	private readonly logger = new Logger(CategorizationScheduler.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		@InjectQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE)
		private readonly queue: Queue<BankTransactionCategorizationQueueData>,
		private readonly configurationService: ConfigurationService,
		private readonly limits: AiLimitsService,
		private readonly clock: Clock,
	) {}

	isEnabled(): boolean {
		return this.configurationService.get('AI_CATEGORIZATION_ENABLED');
	}

	/**
	 * `requestId` makes the jobs the caller's own. An identical batch is otherwise dropped while its job is active, and
	 * that job no longer takes the answer of a row that was corrected and restored meanwhile.
	 */
	async enqueueForTransactions(transactionIds: readonly string[], requestId = ''): Promise<void> {
		if (!this.isEnabled()) return;

		const uniqueIds = [...new Set(transactionIds.filter((id) => id.length > 0))].sort();
		const transactions: BankTransaction[] = [];
		const excludedIds = new Set<string>();
		for (const chunk of chunkArray(uniqueIds, ENQUEUE_LOOKUP_CHUNK_SIZE)) {
			const found = await this.repository.find({
				select: {
					id: true,
					categoryInputHash: true,
					categorySource: true,
					financialEventType: true,
					ownTransferEvidence: true,
				},
				where: {id: In(chunk)},
			});
			transactions.push(...found);
			for (const id of await this.leaveForOwner(chunk)) excludedIds.add(id);
			for (const {id} of found.filter((transaction) => !isModelCategorizable(transaction))) excludedIds.add(id);
		}
		const categorizationIds = uniqueIds.filter((id) => !excludedIds.has(id));
		if (categorizationIds.length === 0) return;
		const {first, later} = await this.limits.admit(categorizationIds);
		if (first.length === 0 && later.length === 0) return;
		const inputHashes = new Map(transactions.map(({id, categoryInputHash}) => [id, categoryInputHash]));
		const jobs = (ids: string[], priority: number) =>
			chunkArray(ids, BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE).map((batch) => ({
				name: CATEGORIZE_BANK_TRANSACTIONS_JOB,
				data: {transactionIds: batch},
				// An identical batch keeps its job ID, so a sweep while the job waits for a retry adds nothing.
				opts: {jobId: createJobId(batch, inputHashes, requestId), priority, ...CATEGORIZE_JOB_OPTIONS},
			}));
		await this.queue.addBulk([
			...jobs(first, CATEGORIZE_NEWEST_ROWS_PRIORITY),
			...jobs(later, CATEGORIZE_HISTORY_PRIORITY),
		]);
	}

	/** A row already skipped is not written again: a sync hands back every row it wrote, changed or not. */
	private async leaveForOwner(transactionIds: readonly string[]): Promise<string[]> {
		const claimable = claimableCondition();
		const result = await this.repository
			.createQueryBuilder()
			.update(BankTransaction)
			.set(skippedValues())
			.where('"id" IN (:...transactionIds)', {transactionIds})
			.andWhere(modelCategorizableSql())
			.andWhere(claimable.sql, claimable.parameters)
			.andWhere('"categoryStatus" IS DISTINCT FROM :skippedStatus', {skippedStatus: 'SKIPPED'})
			.andWhere(aiCategorizationOffSql())
			.returning(['id'])
			.execute();
		const alreadySkipped = await this.repository
			.createQueryBuilder('transaction')
			.select('transaction.id', 'id')
			.where('transaction.id IN (:...transactionIds)', {transactionIds})
			.andWhere('transaction.categoryStatus = :skippedStatus', {skippedStatus: 'SKIPPED'})
			.andWhere(aiCategorizationOffSql())
			.getRawMany<{id: string}>();
		return [...((result.raw ?? []) as {id: string}[]), ...alreadySkipped].map(({id}) => id);
	}

	/**
	 * Every failed correction gets its own job: follow-ups are idempotent and read the current choices, so an extra run
	 * is harmless, while sharing a job id could drop a newer correction behind a running or exhausted job.
	 */
	async enqueueManualCategoryFollowUp(data: ManualCategoryFollowUpJobData): Promise<void> {
		await this.waitForEnqueue(
			this.queue.add(APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB, data, FOLLOW_UP_JOB_OPTIONS),
			'Manual category follow-up',
		);
	}

	/** A failure leaves the rows for the next sweep. */
	async enqueueSkippedForAccount(accountId: string): Promise<void> {
		const enqueued = this.repository
			.createQueryBuilder('transaction')
			.select('transaction.id', 'id')
			.where('transaction.categoryStatus = :skippedStatus', {skippedStatus: 'SKIPPED'})
			.andWhere(modelCategorizableSql('transaction'))
			.andWhere(
				`transaction.bankAccountId IN (SELECT bank_account."id" FROM "bank_accounts" bank_account
					JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
					WHERE connection."accountId" = :accountId)`,
				{accountId},
			)
			.getRawMany<{id: string}>()
			.then((rows) => this.enqueueForTransactions(rows.map(({id}) => id)));
		await this.waitForEnqueue(enqueued, 'Skipped transaction categorization');
	}

	/** The wait is bounded; if Redis is down, the add still completes once the connection returns. */
	private async waitForEnqueue(added: Promise<unknown>, label: string): Promise<void> {
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				const error = new Error('The job was not added in time');
				error.name = 'EnqueueTimeout';
				reject(error);
			}, ENQUEUE_TIMEOUT_MS);
		});
		try {
			await Promise.race([added, timeout]);
		} catch (error) {
			added.catch(() => undefined);
			this.logger.warn(`${label} enqueue failed: ${safeErrorName(error)}`);
		} finally {
			clearTimeout(timer);
		}
	}

	/**
	 * The hourly run skips FAILED rows so a row that keeps failing is not sent to the provider every hour; those are
	 * retried on the next start. A FAILED row a limit stamped waiting is due like a pending one once its day has come.
	 * It takes SKIPPED rows of owners whose switch is on: it can turn back on while a skip is still being written.
	 */
	async reconcilePendingTransactions({includeFailed = true}: {includeFailed?: boolean} = {}): Promise<void> {
		if (!this.isEnabled()) return;

		try {
			const claimable = claimableCondition(
				'transaction',
				includeFailed ? CLAIMABLE_CATEGORIZATION_STATUSES : ['PENDING', 'SKIPPED'],
			);
			const due = includeFailed
				? claimable.sql
				: `(${claimable.sql} OR (transaction."categoryStatus" = 'FAILED' AND transaction."categoryWaitingUntil" <= :today))`;
			const rows = await this.repository
				.createQueryBuilder('transaction')
				.select('transaction.id', 'id')
				.where(modelCategorizableSql('transaction'))
				.andWhere(due, {...claimable.parameters, today: dateInAppTimeZone(this.clock.now())})
				.andWhere(
					`(transaction.categoryStatus <> 'SKIPPED' OR transaction.bankAccountId IN (SELECT bank_account."id"
						FROM "bank_accounts" bank_account
						JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
						JOIN "accounts" owner ON owner."id" = connection."accountId"
						WHERE owner."aiCategorizationEnabled" = true))`,
				)
				.getRawMany<{id: string}>();

			await this.enqueueForTransactions(rows.map(({id}) => id));
		} catch (error) {
			this.logger.warn(`Transaction categorization reconciliation failed: ${safeErrorName(error)}`);
		}
	}

	async onApplicationBootstrap(): Promise<void> {
		// Hourly reconciliation picks up rows left PENDING when an enqueue failed, for example while Redis was down.
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
				jobName: RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
				everyMs: RECONCILE_INTERVAL_MS,
			},
			{enabled: this.isEnabled(), configurationService: this.configurationService, logger: this.logger},
		);
		// The startup sweep runs in the background: a large backlog or a stalled Redis connection must not hold up
		// boot. It logs its own failures. Tests skip it because their schema is recreated empty on every boot.
		if (this.configurationService.get('NODE_ENV') !== 'test') void this.reconcilePendingTransactions();
	}
}

function createJobId(
	transactionIds: readonly string[],
	inputHashes: ReadonlyMap<string, string | null>,
	requestId: string,
): string {
	const jobInput = transactionIds.map((id) => `${id}:${inputHashes.get(id) ?? ''}`).join('\n') + requestId;
	return `categorize-${createHash('sha256').update(jobInput).digest('hex')}`;
}
