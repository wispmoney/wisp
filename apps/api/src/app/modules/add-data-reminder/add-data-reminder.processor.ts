import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {ADD_DATA_REMINDER_QUEUE, SEND_ADD_DATA_REMINDER_JOB} from './add-data-reminder-queue.constants';
import {type AddDataReminderJob, AddDataReminderService} from './add-data-reminder.service';

@Processor(ADD_DATA_REMINDER_QUEUE)
export class AddDataReminderProcessor extends WorkerHost {
	constructor(private readonly addDataReminderService: AddDataReminderService) {
		super();
	}

	async process(job: Job<AddDataReminderJob>): Promise<void> {
		if (job.name === SEND_ADD_DATA_REMINDER_JOB) await this.addDataReminderService.send(job.data);
	}
}
