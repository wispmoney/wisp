import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {LessThan, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	ACCOUNT_CLEANUP_QUEUE,
	DELETE_UNCONFIRMED_ACCOUNTS_JOB,
	UNCONFIRMED_ACCOUNT_CLEANUP_SCHEDULER_ID,
} from '@core/queue/queue.constants';

import {AccountDeletionService} from './account-deletion.service';
import {Account} from './account.entity';

export const UNCONFIRMED_ACCOUNT_DAYS = 7;

/** Deletes, once a day, accounts whose email is still unconfirmed seven days after sign-up. */
@Injectable()
export class UnconfirmedAccountCleanupService implements OnModuleInit {
	private readonly logger = new Logger(UnconfirmedAccountCleanupService.name);

	constructor(
		@InjectRepository(Account) private readonly accountRepository: Repository<Account>,
		@InjectQueue(ACCOUNT_CLEANUP_QUEUE) private readonly queue: Queue,
		private readonly accountDeletionService: AccountDeletionService,
		private readonly configurationService: ConfigurationService,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: UNCONFIRMED_ACCOUNT_CLEANUP_SCHEDULER_ID,
				jobName: DELETE_UNCONFIRMED_ACCOUNTS_JOB,
				pattern: '30 3 * * *',
			},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async deleteUnconfirmed(now = new Date()): Promise<number> {
		const signedUpBefore = new Date(now.getTime() - UNCONFIRMED_ACCOUNT_DAYS * 24 * 60 * 60 * 1000);
		const where = {isEmailVerified: false, createdAt: LessThan(signedUpBefore)};
		const candidates = await this.accountRepository.find({select: {id: true}, where});

		let deleted = 0;
		for (const {id} of candidates) {
			// Read again just before deleting, so an address confirmed since the list was made is kept.
			const account = await this.accountRepository.findOneBy({id, ...where});
			if (!account) continue;
			// The address was never confirmed, so it gets no email about the deletion.
			await this.accountDeletionService.remove(account, {farewell: false});
			deleted++;
		}
		if (deleted > 0) this.logger.log(`Deleted ${deleted} unconfirmed accounts.`);
		return deleted;
	}
}
