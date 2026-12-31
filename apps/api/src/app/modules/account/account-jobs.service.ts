import {getQueueToken} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {ModuleRef} from '@nestjs/core';
import {Queue} from 'bullmq';

import {settleAll} from '@core/async/settle-all';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {Account} from '@modules/account/account.entity';
import {ADD_DATA_REMINDER_QUEUE} from '@modules/add-data-reminder/add-data-reminder-queue.constants';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {MERCHANT_LOGO_QUEUE} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {PUSH_NOTIFICATION_QUEUE} from '@modules/notifications/push-notification-queue.constants';

const QUEUES_NAMING_ACCOUNTS = [
	ADD_DATA_REMINDER_QUEUE,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	EMAIL_QUEUE,
	MERCHANT_LOGO_QUEUE,
	PUSH_NOTIFICATION_QUEUE,
];

type AccountJobData = {accountId?: Account['id']};

@Injectable()
export class AccountJobsService {
	constructor(private readonly moduleRef: ModuleRef) {}

	async removeAll(accountId: Account['id']): Promise<void> {
		const queues = QUEUES_NAMING_ACCOUNTS.map((name) =>
			this.moduleRef.get<Queue<AccountJobData>>(getQueueToken(name), {strict: false}),
		);
		await settleAll(queues.map((queue) => removeJobs(queue, accountId)));
	}
}

async function removeJobs(queue: Queue<AccountJobData>, accountId: Account['id']): Promise<void> {
	const jobs = await queue.getJobs(['waiting', 'prioritized', 'delayed', 'completed', 'failed']);
	await settleAll(jobs.filter(({data}) => data.accountId === accountId).map((job) => job.remove()));
}
