import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {ACCOUNT_CLEANUP_QUEUE, DELETE_UNCONFIRMED_ACCOUNTS_JOB} from '@core/queue/queue.constants';

import {UnconfirmedAccountCleanupService} from './unconfirmed-account-cleanup.service';

@Processor(ACCOUNT_CLEANUP_QUEUE)
export class UnconfirmedAccountCleanupProcessor extends WorkerHost {
	constructor(private readonly cleanupService: UnconfirmedAccountCleanupService) {
		super();
	}

	async process(job: Job): Promise<void> {
		if (job.name !== DELETE_UNCONFIRMED_ACCOUNTS_JOB) return;
		await this.cleanupService.deleteUnconfirmed();
	}
}
