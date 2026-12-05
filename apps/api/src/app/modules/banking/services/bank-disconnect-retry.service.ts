import {InjectQueue, OnWorkerEvent, Processor, WorkerHost} from '@nestjs/bullmq';
import {Injectable, Logger} from '@nestjs/common';
import {Job, Queue, UnrecoverableError} from 'bullmq';

import {ConfigurationService} from '@core/config/config.service';
import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {BANK_DISCONNECT_QUEUE, RETRY_BANK_DISCONNECT_JOB} from '@core/queue/queue.constants';

import {BankingConsentRevocationService} from './banking-consent-revocation.service';

/** Tries before a disconnect counts as failed for good; with the default wait the last runs about 34 hours on. */
export const BANK_DISCONNECT_ATTEMPTS = 12;
export const BANK_DISCONNECT_FAILED_SUBJECT = 'A bank disconnect failed and Wisp stopped retrying';

type BankDisconnectJobData = {
	/** The provider session, encrypted as the connection stored it. */
	providerSessionId: string;
};

/**
 * Keeps trying to close bank consents Wisp no longer keeps, from a deleted account or a refused authorization, at the
 * provider, with a growing wait (`BANK_DISCONNECT_RETRY_DELAY_MS`, doubled after each try), until the provider confirms
 * or the tries run out.
 */
@Injectable()
export class BankDisconnectRetryService {
	constructor(
		@InjectQueue(BANK_DISCONNECT_QUEUE) private readonly queue: Queue<BankDisconnectJobData>,
		private readonly configurationService: ConfigurationService,
	) {}

	async retryLater(encryptedSessionIds: readonly string[]): Promise<void> {
		if (encryptedSessionIds.length === 0) return;
		const delay = this.configurationService.get('BANK_DISCONNECT_RETRY_DELAY_MS');
		await this.queue.addBulk(
			encryptedSessionIds.map((providerSessionId) => ({
				name: RETRY_BANK_DISCONNECT_JOB,
				data: {providerSessionId},
				opts: {
					delay,
					attempts: BANK_DISCONNECT_ATTEMPTS,
					backoff: {type: 'exponential', delay},
					removeOnComplete: true,
					removeOnFail: {age: 7 * 86_400, count: 100},
				},
			})),
		);
	}
}

class BankDisconnectFailedError extends Error {
	constructor(failure: string) {
		super(failure);
		this.name = 'BankDisconnectFailedError';
	}
}

@Processor(BANK_DISCONNECT_QUEUE)
export class BankDisconnectRetryProcessor extends WorkerHost {
	private readonly logger = new Logger(BankDisconnectRetryProcessor.name);

	constructor(
		private readonly revocationService: BankingConsentRevocationService,
		private readonly operatorAlertService: OperatorAlertService,
	) {
		super();
	}

	async process(job: Job<BankDisconnectJobData>): Promise<void> {
		if (job.name !== RETRY_BANK_DISCONNECT_JOB) return;
		const failure = await this.revocationService.revokeSession(job.data.providerSessionId);
		if (!failure) return;
		// A session id Wisp can no longer decrypt will not decrypt on a later try either.
		if (failure.startsWith('encryption_')) throw new UnrecoverableError(failure);
		throw new BankDisconnectFailedError(failure);
	}

	@OnWorkerEvent('failed')
	async onFailed(job: Job<BankDisconnectJobData> | undefined, error: Error): Promise<void> {
		if (!job || job.name !== RETRY_BANK_DISCONNECT_JOB) return;
		const lasting = error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
		if (!lasting) return;
		this.logger.error(`Bank disconnect failed for good after ${job.attemptsMade} tries: ${error.message}`);
		await this.operatorAlertService.send({
			kind: 'bank-disconnect-failed',
			subject: BANK_DISCONNECT_FAILED_SUBJECT,
			text: [
				"Wisp couldn't close a bank consent it no longer keeps at Enable Banking. It has stopped trying.",
				`Last failure: ${error.message}. The API log has a line for each disconnect Wisp stopped retrying.`,
				'The consent ends when it expires at the bank, or you can revoke it in the Enable Banking control panel.',
			].join('\n\n'),
		});
	}
}
