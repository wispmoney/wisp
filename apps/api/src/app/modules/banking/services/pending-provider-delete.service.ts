import {InjectQueue, Processor, WorkerHost} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {Job, Queue} from 'bullmq';
import {DataSource, EntityManager} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	PENDING_PROVIDER_DELETE_QUEUE,
	PENDING_PROVIDER_DELETE_SCHEDULER_ID,
	RETRY_PENDING_PROVIDER_DELETES_JOB,
} from '@core/queue/queue.constants';
import {Clock} from '@core/time/clock';

import {safeErrorName} from '../banking.utils';
import {PendingProviderDelete, ProviderDeleteKind} from '../pending-provider-delete.entity';
import {BankingConsentRevocationService, CONSENT_REVOCATION_TIMEOUT_MS} from './banking-consent-revocation.service';

/** Retries before a pending delete is given up; with the default wait the last runs about 34 hours on. */
export const BANK_DISCONNECT_ATTEMPTS = 12;
export const BANK_DISCONNECT_FAILED_SUBJECT = 'A bank disconnect failed and Wisp stopped retrying';
const SWEEP_INTERVAL_MS = 60_000;
const SWEEP_BATCH_SIZE = 50;

type ClaimedDelete = Pick<PendingProviderDelete, 'id' | 'provider' | 'kind' | 'reference' | 'tries'>;

/**
 * Keeps provider references Wisp has dropped (`pending_provider_deletes`) until the provider confirms them deleted.
 * A sweep retries each due row with a growing wait (`PENDING_PROVIDER_DELETE_RETRY_DELAY_MS`, doubled after each try), and
 * after the last try marks it given up and alerts the operator.
 */
@Injectable()
export class PendingProviderDeleteService implements OnModuleInit {
	private readonly logger = new Logger(PendingProviderDeleteService.name);

	constructor(
		private readonly dataSource: DataSource,
		@InjectQueue(PENDING_PROVIDER_DELETE_QUEUE) private readonly queue: Queue,
		private readonly configurationService: ConfigurationService,
		private readonly revocationService: BankingConsentRevocationService,
		private readonly operatorAlertService: OperatorAlertService,
		private readonly clock: Clock,
	) {}

	isEnabled(): boolean {
		return this.configurationService.get('BANKING_INTEGRATION_ENABLED') !== false;
	}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: PENDING_PROVIDER_DELETE_SCHEDULER_ID,
				jobName: RETRY_PENDING_PROVIDER_DELETES_JOB,
				everyMs: SWEEP_INTERVAL_MS,
			},
			{enabled: this.isEnabled(), configurationService: this.configurationService, logger: this.logger},
		);
	}

	/**
	 * Records encrypted references the provider has not confirmed deleted, in the caller's transaction, so they are
	 * kept exactly when the rows that named them go. Resolves each reference's row id.
	 */
	async record(
		manager: EntityManager,
		provider: string,
		kind: ProviderDeleteKind,
		encryptedReferences: readonly string[],
	): Promise<Map<string, PendingProviderDelete['id']>> {
		if (encryptedReferences.length === 0) return new Map();
		// The first try is still running: its call's time limit passes before the row is due.
		const nextTryAt = new Date(this.clock.now().getTime() + CONSENT_REVOCATION_TIMEOUT_MS + this.retryDelay());
		const result = await manager
			.createQueryBuilder()
			.insert()
			.into(PendingProviderDelete)
			.values(encryptedReferences.map((reference) => ({provider, kind, reference, nextTryAt})))
			.returning(['id', 'reference'])
			.execute();
		return new Map(
			(result.raw as Array<Pick<PendingProviderDelete, 'id' | 'reference'>>).map(({id, reference}) => [
				reference,
				id,
			]),
		);
	}

	/** Drops rows whose reference the provider has since confirmed deleted. */
	async forget(ids: readonly PendingProviderDelete['id'][]): Promise<void> {
		if (ids.length === 0) return;
		await this.dataSource.getRepository(PendingProviderDelete).delete(ids as PendingProviderDelete['id'][]);
	}

	/**
	 * Drops the recorded rows whose reference the provider confirmed, keeping the `unconfirmed` ones. Never throws: a
	 * row left behind is retried, and the provider reports it already gone.
	 */
	async forgetConfirmed(
		idByReference: ReadonlyMap<string, PendingProviderDelete['id']>,
		unconfirmed: readonly string[],
	): Promise<void> {
		const kept = new Set(unconfirmed);
		try {
			await this.forget([...idByReference].flatMap(([reference, id]) => (kept.has(reference) ? [] : [id])));
		} catch (error) {
			this.logger.warn(`Confirmed provider deletes could not be dropped: ${safeErrorName(error)}`);
		}
	}

	/** Tries the first delete of recorded sessions right away, dropping the rows the provider confirms. */
	async closeRecorded(idByReference: ReadonlyMap<string, PendingProviderDelete['id']>): Promise<void> {
		if (idByReference.size === 0) return;
		const unconfirmed = await this.revocationService.revokeSessions(
			[...idByReference.keys()].map((providerSessionId) => ({providerSessionId})),
		);
		await this.forgetConfirmed(idByReference, unconfirmed);
	}

	/** Gives up rows past their last retry, then retries every other due row once. Resolves how many it tried. */
	async sweep(): Promise<number> {
		if (!this.isEnabled()) return 0;
		const now = this.clock.now();
		const startedAt = Date.now();
		let tried = 0;
		for (;;) {
			const batchStart = new Date(now.getTime() + Date.now() - startedAt);
			await this.giveUpUnfinished(batchStart);
			const claimed = await this.claimDue(batchStart);
			tried += claimed.length;
			const signal = AbortSignal.timeout(CONSENT_REVOCATION_TIMEOUT_MS);
			await Promise.all(
				claimed.map(async (row) => {
					try {
						await this.retry(row, batchStart, signal);
					} catch (error) {
						this.logger.warn(
							`Pending provider delete ${row.id} could not be retried: ${safeErrorName(error)}`,
						);
					}
				}),
			);
			if (claimed.length < SWEEP_BATCH_SIZE) return tried;
		}
	}

	/**
	 * Counts the try and sets the next one before the provider call, so a crash mid-call loses neither the row nor a
	 * try, and another sweep skips rows this one holds.
	 */
	private async claimDue(now: Date): Promise<ClaimedDelete[]> {
		const result = await this.dataSource
			.createQueryBuilder()
			.update(PendingProviderDelete)
			.set({
				tries: () => '"tries" + 1',
				// SET reads "tries" from before the update: the wait after retry n is the delay times 2^(n-1). It counts
				// from the end of the provider call's time limit, however long the call takes.
				nextTryAt: () =>
					`:now::timestamptz + make_interval(secs => :callSeconds + :delaySeconds * power(2, "tries"))`,
			})
			.where(
				`"id" IN (SELECT "id" FROM "pending_provider_deletes"
					WHERE "givenUpAt" IS NULL AND "nextTryAt" <= :now AND "tries" < :attempts
					ORDER BY "nextTryAt" LIMIT :limit FOR UPDATE SKIP LOCKED)`,
			)
			.setParameters({
				now,
				attempts: BANK_DISCONNECT_ATTEMPTS,
				callSeconds: CONSENT_REVOCATION_TIMEOUT_MS / 1000,
				delaySeconds: this.retryDelay() / 1000,
				limit: SWEEP_BATCH_SIZE,
			})
			.returning(['id', 'provider', 'kind', 'reference', 'tries'])
			.execute();
		return result.raw as ClaimedDelete[];
	}

	/** Runs before each claim, so a row whose last retry lost its outcome is given up instead of tried a 13th time. */
	private async giveUpUnfinished(now: Date): Promise<void> {
		const unfinished = await this.dataSource
			.getRepository(PendingProviderDelete)
			.createQueryBuilder('row')
			.select(['row.id', 'row.tries'])
			.where('row.givenUpAt IS NULL AND row.tries >= :attempts AND row.nextTryAt <= :now', {
				attempts: BANK_DISCONNECT_ATTEMPTS,
				now,
			})
			.getMany();
		for (const row of unfinished) await this.giveUp(row, 'outcome_unknown', now);
	}

	private async retry(row: ClaimedDelete, now: Date, signal: AbortSignal): Promise<void> {
		const failure = await this.revocationService.deleteAtProvider(row, signal);
		if (!failure) {
			await this.forget([row.id]);
			return;
		}
		if (row.tries < BANK_DISCONNECT_ATTEMPTS) return;
		await this.giveUp(row, failure, now);
	}

	/** Alerts before marking, so a crash in between alerts again rather than never. */
	private async giveUp(row: Pick<PendingProviderDelete, 'id' | 'tries'>, failure: string, now: Date): Promise<void> {
		this.logger.error(`Pending provider delete ${row.id} given up after ${row.tries} tries: ${failure}`);
		await this.operatorAlertService.send({
			kind: 'bank-disconnect-failed',
			subject: BANK_DISCONNECT_FAILED_SUBJECT,
			text: [
				"Wisp couldn't close a bank consent it no longer keeps. It has stopped trying.",
				'The API log names the last failure.',
				'Each reference Wisp stopped retrying stays in the pending_provider_deletes table, encrypted, with "givenUpAt" set. A read-only query finds them.',
				'To revoke one by hand, decrypt it with the banking encryption key. Then delete it at the provider.',
			].join('\n\n'),
		});
		await this.dataSource.getRepository(PendingProviderDelete).update({id: row.id}, {givenUpAt: now});
	}

	private retryDelay(): number {
		return this.configurationService.get('PENDING_PROVIDER_DELETE_RETRY_DELAY_MS');
	}
}

@Processor(PENDING_PROVIDER_DELETE_QUEUE)
export class PendingProviderDeleteProcessor extends WorkerHost {
	constructor(private readonly pendingDeletes: PendingProviderDeleteService) {
		super();
	}

	async process(job: Job): Promise<void> {
		if (job.name !== RETRY_PENDING_PROVIDER_DELETES_JOB) return;
		await this.pendingDeletes.sweep();
	}
}
