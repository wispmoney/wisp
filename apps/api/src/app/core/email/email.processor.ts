import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {EMAIL_QUEUE} from '@core/queue/queue.constants';

import {type EmailJobData, EmailService} from './email.service';

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
	constructor(private readonly emailService: EmailService) {
		super();
	}

	async process(job: Job<EmailJobData>) {
		await this.emailService.deliverQueued(job.data);
	}
}
