import {MailerService} from '@nestjs-modules/mailer';
import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';
import {randomUUID} from 'node:crypto';

import {EMAIL_QUEUE} from '@core/queue/queue.constants';

import type {EmailJobData} from './email.service';

const NO_AUTOMATIC_REPLY_HEADERS = {
	'Auto-Submitted': 'auto-generated',
	'X-Auto-Response-Suppress': 'OOF, AutoReply',
};

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
	constructor(private readonly mailerService: MailerService) {
		super();
	}

	async process(job: Job<EmailJobData>) {
		const {accountId, ...mailOptions} = job.data;
		await this.mailerService.sendMail({
			...mailOptions,
			// Email clients: Gmail groups emails with the same subject into one conversation unless their References differ.
			references: `<${randomUUID()}@wispmoney.com>`,
			headers: NO_AUTOMATIC_REPLY_HEADERS,
		});
	}
}
