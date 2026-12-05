import {OnWorkerEvent, Processor, WorkerHost} from '@nestjs/bullmq';
import {Logger} from '@nestjs/common';
import {Job, UnrecoverableError} from 'bullmq';

import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {BANK_DISCONNECT_QUEUE, RETRY_BANK_DISCONNECT_JOB} from '@core/queue/queue.constants';

import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {BANK_DISCONNECT_FAILED_SUBJECT} from './pending-provider-delete.service';

type BankDisconnectJobData = {
	/** The provider session, encrypted as the connection stored it. */
	providerSessionId: string;
};

class BankDisconnectFailedError extends Error {
	constructor(failure: string) {
		super(failure);
		this.name = 'BankDisconnectFailedError';
	}
}

/**
 * Runs bank disconnect retry jobs left in Redis; nothing queues new ones (refused deletes go to
 * `pending_provider_deletes`). It goes once the queue has drained (WISP-282).
 */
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
