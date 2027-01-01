import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {EMAIL_QUEUE} from '@core/queue/queue.constants';

import {EmailDeliveryService} from './email-delivery.service';
import type {EmailJobData} from './email.service';

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
	constructor(private readonly delivery: EmailDeliveryService) {
		super();
	}

	async process({data}: Job<EmailJobData>) {
		if (data.accountId === undefined) await this.delivery.toOperator(data);
		else await this.delivery.toAccount(data);
	}
}
