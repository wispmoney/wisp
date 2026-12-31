import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnApplicationBootstrap} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankTransactionCategoryFollowUp} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {createHash} from 'node:crypto';
import {In, Repository, UpdateQueryBuilder} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {BankTransaction} from '../bank-transaction.entity';
import {chunkArray} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankTransactionCategorizationUnavailableError} from './bank-transaction-categorization.provider';
import {CLAIMABLE_CATEGORIZATION_STATUSES} from './bank-transaction-categorization.types';
import {QueuedRow, batchByMerchant} from './categorization-batches';
import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
	CATEGORIZE_HISTORY_PRIORITY,
	CATEGORIZE_NEWEST_ROWS_PRIORITY,
	RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
} from './categorization-queue.constants';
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
	followUps: BankTransactionCategoryFollowUp[];
	undoId?: string;
};
export type BankTransactionCategorizationQueueData =
	BankTransactionCategorizationJobData | ManualCategoryFollowUpJobData | Record<string, never>;

const RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
const FOLLOW_UP_JOB_OPTIONS = {
	attempts: 8,
	backoff: {type: 'exponential', delay: 5_000},
	removeOnComplete: true,
	removeOnFail: {age: 7 * 86_400, count: 100},
} as const;
// PostgreSQL: at most 65,535 bind parameters per query.
const ENQUEUE_LOOKUP_CHUNK_SIZE = 1_000;
// BullMQ: the queue connection retries forever while Redis is down.
const ENQUEUE_TIMEOUT_MS = 2_000;
const CATEGORIZATION_RETRY_BACKOFF_TYPE = 'categorization-retry';
const UNAVAILABLE_RETRY_DELAYS_MS = [60_000, 120_000, 300_000, 600_000, 1_200_000] as const;
const ORDINARY_RETRY_ATTEMPTS = 3;
const ORDINARY_RETRY_BASE_DELAY_MS = 1_000;
const CATEGORIZE_JOB_OPTIONS = {
	attempts: UNAVAILABLE_RETRY_DELAYS_MS.length + 1,
	backoff: {type: CATEGORIZATION_RETRY_BACKOFF_TYPE},
	removeOnFail: true,
} as const;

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

	async enqueueForTransactions(transactionIds: readonly string[], requestId = ''): Promise<void> {
		const uniqueIds = [...new Set(transactionIds.filter((id) => id.length > 0))].sort();
		if (!this.isEnabled()) {
			for (const chunk of chunkArray(uniqueIds, ENQUEUE_LOOKUP_CHUNK_SIZE))
				await this.skipWaitingRows()
					.andWhere('"id" IN (:...transactionIds)', {transactionIds: chunk})
					.execute();
			return;
		}
		const inputHashes = new Map<string, string | null>();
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
			for (const {id, categoryInputHash} of found) inputHashes.set(id, categoryInputHash);
			for (const id of await this.leaveForOwner(chunk)) excludedIds.add(id);
			for (const {id} of found.filter((transaction) => !isModelCategorizable(transaction))) excludedIds.add(id);
		}
		const categorizationIds = uniqueIds.filter((id) => !excludedIds.has(id));
		if (categorizationIds.length === 0) return;
		const {first, later} = await this.limits.admit(categorizationIds);
		if (first.length === 0 && later.length === 0) return;
		const jobs = (rows: readonly QueuedRow[], priority: number) =>
			batchByMerchant(rows).map((batch) => ({
				name: CATEGORIZE_BANK_TRANSACTIONS_JOB,
				data: {transactionIds: batch},
				opts: {jobId: createJobId(batch, inputHashes, requestId), priority, ...CATEGORIZE_JOB_OPTIONS},
			}));
		await this.queue.addBulk([
			...jobs(first, CATEGORIZE_NEWEST_ROWS_PRIORITY),
			...jobs(later, CATEGORIZE_HISTORY_PRIORITY),
		]);
	}

	// apps/api/docs/categorization.md, "Pipeline order": rows already SKIPPED are read separately and not written again.
	private async leaveForOwner(transactionIds: readonly string[]): Promise<string[]> {
		const result = await this.skipWaitingRows()
			.andWhere('"id" IN (:...transactionIds)', {transactionIds})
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

	private skipWaitingRows(): UpdateQueryBuilder<BankTransaction> {
		const claimable = claimableCondition();
		return this.repository
			.createQueryBuilder()
			.update(BankTransaction)
			.set(skippedValues())
			.where(modelCategorizableSql())
			.andWhere(claimable.sql, claimable.parameters)
			.andWhere('"categoryStatus" IS DISTINCT FROM :skippedStatus', {skippedStatus: 'SKIPPED'});
	}

	// apps/api/docs/corrections-and-undo.md, "Retried follow-ups": each failed follow-up gets its own job with no fixed job id.
	async enqueueManualCategoryFollowUp(data: ManualCategoryFollowUpJobData): Promise<void> {
		await this.waitForEnqueue(
			this.queue.add(APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB, data, FOLLOW_UP_JOB_OPTIONS),
			'Manual category follow-up',
		);
	}

	async enqueueSkippedForAccount(accountId: string): Promise<void> {
		const enqueued = this.repository
			.createQueryBuilder('transaction')
			.select('transaction.id', 'id')
			.where('transaction.categoryStatus = :skippedStatus', {skippedStatus: 'SKIPPED'})
			.andWhere(modelCategorizableSql('transaction'))
			.andWhere(ownedBankAccountSql(':accountId', 'transaction."bankAccountId"'), {accountId})
			.getRawMany<{id: string}>()
			.then((rows) => this.enqueueForTransactions(rows.map(({id}) => id)));
		await this.waitForEnqueue(enqueued, 'Skipped transaction categorization');
	}

	// BullMQ: the queue connection retries while Redis is down, so an add that outlasts this wait still lands later.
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

	// apps/api/docs/categorization.md, "Pipeline order": the hourly sweep takes SKIPPED rows of owners whose switch is on.
	async reconcilePendingTransactions({includeFailed = true}: {includeFailed?: boolean} = {}): Promise<void> {
		try {
			if (!this.isEnabled()) {
				await this.skipWaitingRows().execute();
				return;
			}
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
					`(transaction.categoryStatus <> 'SKIPPED' OR ${ownedBankAccountSql(
						'ANY (SELECT owner."id" FROM "accounts" owner WHERE owner."aiCategorizationEnabled" = true)',
						'transaction."bankAccountId"',
					)})`,
				)
				.getRawMany<{id: string}>();

			await this.enqueueForTransactions(rows.map(({id}) => id));
		} catch (error) {
			this.logger.warn(`Transaction categorization reconciliation failed: ${safeErrorName(error)}`);
		}
	}

	async onApplicationBootstrap(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
				jobName: RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
				everyMs: RECONCILE_INTERVAL_MS,
			},
			{enabled: this.isEnabled(), configurationService: this.configurationService, logger: this.logger},
		);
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
