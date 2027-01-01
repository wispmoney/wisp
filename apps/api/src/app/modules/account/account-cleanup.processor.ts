import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {
	ACCOUNT_CLEANUP_QUEUE,
	CLEAN_UP_INACTIVE_ACCOUNTS_JOB,
	DELETE_UNCONFIRMED_ACCOUNTS_JOB,
	DELETE_UNUSED_DEMOS_JOB,
} from './account-cleanup-queue.constants';
import {InactiveAccountService} from './inactive-account.service';
import {UnconfirmedAccountCleanupService} from './unconfirmed-account-cleanup.service';
import {UnusedDemoCleanupService} from './unused-demo-cleanup.service';

@Processor(ACCOUNT_CLEANUP_QUEUE)
export class AccountCleanupProcessor extends WorkerHost {
	constructor(
		private readonly cleanupService: UnconfirmedAccountCleanupService,
		private readonly inactiveAccountService: InactiveAccountService,
		private readonly unusedDemos: UnusedDemoCleanupService,
	) {
		super();
	}

	async process(job: Job): Promise<void> {
		if (job.name === DELETE_UNCONFIRMED_ACCOUNTS_JOB) await this.cleanupService.deleteUnconfirmed();
		if (job.name === CLEAN_UP_INACTIVE_ACCOUNTS_JOB) await this.inactiveAccountService.run();
		if (job.name === DELETE_UNUSED_DEMOS_JOB) await this.unusedDemos.deleteUnused();
	}
}
