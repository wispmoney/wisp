import {ISendMailOptions, MailerService} from '@nestjs-modules/mailer';
import {InjectQueue} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';

import {DemoLocks} from '@core/demo/demo-locks';
import {EMAIL_QUEUE, SEND_EMAIL_JOB} from '@core/queue/queue.constants';

export type EmailOptions = Omit<ISendMailOptions, 'to'> & {to: string};
export type EmailJobData = EmailOptions & {accountId?: string};

const IDEMPOTENT_JOB_RETENTION = {age: 7 * 24 * 60 * 60};

const NO_AUTOMATIC_REPLY_HEADERS = {
	'Auto-Submitted': 'auto-generated',
	'X-Auto-Response-Suppress': 'OOF, AutoReply',
};

@Injectable()
export class EmailService {
	constructor(
		@InjectQueue(EMAIL_QUEUE) private readonly emailQueue: Queue<EmailJobData>,
		private readonly mailer: MailerService,
		private readonly demoLocks: DemoLocks,
	) {}

	async deliverNow(options: EmailOptions, accountId: string): Promise<void> {
		await this.demoLocks.ensureRealAccount(accountId);
		await this.deliver(options);
	}

	async deliverQueued({accountId: _accountId, ...options}: EmailJobData): Promise<void> {
		await this.deliver(options);
	}

	async send(options: EmailOptions, accountId: string, jobId?: string): Promise<void> {
		await this.demoLocks.ensureRealAccount(accountId);
		await this.enqueue({...options, accountId}, jobId);
	}

	async sendToOperator(options: EmailOptions, jobId: string): Promise<void> {
		await this.enqueue(options, jobId);
	}

	private async deliver(options: EmailOptions): Promise<void> {
		await this.mailer.sendMail({
			...options,
			// Email clients: Gmail groups emails with the same subject into one conversation unless their References differ.
			references: `<${randomUUID()}@wispmoney.com>`,
			headers: NO_AUTOMATIC_REPLY_HEADERS,
		});
	}

	private async enqueue(data: EmailJobData, jobId: string | undefined): Promise<void> {
		await this.emailQueue.add(
			SEND_EMAIL_JOB,
			data,
			jobId
				? {jobId, removeOnComplete: IDEMPOTENT_JOB_RETENTION, removeOnFail: IDEMPOTENT_JOB_RETENTION}
				: undefined,
		);
	}
}
