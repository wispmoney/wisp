import {ISendMailOptions, MailerService} from '@nestjs-modules/mailer';
import {InjectQueue} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';

import {EMAIL_QUEUE, SEND_EMAIL_JOB} from '@core/queue/queue.constants';

export type EmailJobData = ISendMailOptions & {accountId?: string};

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
	) {}

	async deliverNow(options: ISendMailOptions): Promise<void> {
		await this.mailer.sendMail({
			...options,
			// Email clients: Gmail groups emails with the same subject into one conversation unless their References differ.
			references: `<${randomUUID()}@wispmoney.com>`,
			headers: NO_AUTOMATIC_REPLY_HEADERS,
		});
	}

	async send(options: ISendMailOptions, accountId: string | undefined, jobId?: string) {
		await this.emailQueue.add(
			SEND_EMAIL_JOB,
			{...options, accountId},
			jobId
				? {jobId, removeOnComplete: IDEMPOTENT_JOB_RETENTION, removeOnFail: IDEMPOTENT_JOB_RETENTION}
				: undefined,
		);
	}

	async cancelPendingForAccount(accountId: string) {
		const jobs = await this.emailQueue.getJobs(['waiting', 'delayed', 'completed', 'failed']);
		await Promise.all(jobs.filter((job) => job.data.accountId === accountId).map((job) => job.remove()));
	}
}
