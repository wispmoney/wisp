import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {LessThanOrEqual, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {Clock} from '@core/time/clock';

import {
	ACCOUNT_CLEANUP_QUEUE,
	DELETE_UNUSED_DEMOS_JOB,
	UNUSED_DEMO_CLEANUP_SCHEDULER_ID,
} from './account-cleanup-queue.constants';
import {AccountDeletionService} from './account-deletion.service';
import {Account} from './account.entity';
import {USE_IS_SAVED_EVERY_MS} from './demo-account';

const UNUSED_DEMO_MS = 60 * 60 * 1000 + USE_IS_SAVED_EVERY_MS;
const CHECK_EVERY_MS = 5 * 60 * 1000;

@Injectable()
export class UnusedDemoCleanupService implements OnModuleInit {
	private readonly logger = new Logger(UnusedDemoCleanupService.name);

	constructor(
		@InjectRepository(Account) private readonly accounts: Repository<Account>,
		@InjectQueue(ACCOUNT_CLEANUP_QUEUE) private readonly queue: Queue,
		private readonly accountDeletion: AccountDeletionService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: UNUSED_DEMO_CLEANUP_SCHEDULER_ID,
				jobName: DELETE_UNUSED_DEMOS_JOB,
				everyMs: CHECK_EVERY_MS,
			},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async deleteUnused(): Promise<void> {
		const unused = {demoLastUsedAt: LessThanOrEqual(new Date(this.clock.now().getTime() - UNUSED_DEMO_MS))};
		const demos = await this.accounts.find({select: {id: true}, where: unused});
		for (const {id} of demos) {
			try {
				await this.accountDeletion.removeIf(id, (manager) =>
					manager.getRepository(Account).existsBy({id, ...unused}),
				);
			} catch (error) {
				this.logger.warn(`An unused demo could not be deleted: ${safeErrorName(error)}`);
			}
		}
	}
}
