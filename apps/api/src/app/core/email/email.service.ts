import {InjectQueue} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {JobsOptions, Queue} from 'bullmq';

import {DemoLocks} from '@core/demo/demo-locks';
import {EMAIL_QUEUE, SEND_EMAIL_JOB} from '@core/queue/queue.constants';

import {type AccountEmail, EmailDeliveryService, type EmailOptions, type OperatorEmail} from './email-delivery.service';

export type EmailJobData = AccountEmail | OperatorEmail;

const IDEMPOTENT_JOB_RETENTION = {age: 7 * 24 * 60 * 60};

@Injectable()
export class EmailService {
	constructor(
		@InjectQueue(EMAIL_QUEUE) private readonly emailQueue: Queue<EmailJobData>,
		private readonly delivery: EmailDeliveryService,
		private readonly demoLocks: DemoLocks,
	) {}

	async deliverNow(options: EmailOptions, accountId: string): Promise<void> {
		await this.delivery.toAccount({...options, accountId});
	}

	async send(options: EmailOptions, accountId: string, jobId?: string): Promise<void> {
		await this.demoLocks.ensureRealAccount(accountId);
		await this.enqueue(
			{...options, accountId},
			jobId
				? {jobId, removeOnComplete: IDEMPOTENT_JOB_RETENTION, removeOnFail: IDEMPOTENT_JOB_RETENTION}
				: undefined,
		);
	}

	async sendToOperator({subject, text}: OperatorEmail, jobId: string): Promise<void> {
		await this.enqueue({subject, text}, {jobId, removeOnComplete: IDEMPOTENT_JOB_RETENTION, removeOnFail: true});
	}

	private async enqueue(data: EmailJobData, options: JobsOptions | undefined): Promise<void> {
		await this.emailQueue.add(SEND_EMAIL_JOB, data, options);
	}
}
