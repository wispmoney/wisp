import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {IMPORT_REMINDER_QUEUE, SEND_IMPORT_REMINDERS_JOB} from './import-reminder-queue.constants';
import {ImportReminderService} from './import-reminder.service';

@Processor(IMPORT_REMINDER_QUEUE)
export class ImportReminderProcessor extends WorkerHost {
	constructor(private readonly importReminderService: ImportReminderService) {
		super();
	}

	async process(job: Job): Promise<void> {
		if (job.name !== SEND_IMPORT_REMINDERS_JOB) return;
		await this.importReminderService.sendDue();
	}
}
