import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';

import {EmailModule} from '@core/email/email.module';
import {IMPORT_REMINDER_QUEUE} from '@core/queue/queue.constants';

import {ImportReminderController} from './api/import-reminder.controller';
import {ImportReminderProcessor} from './import-reminder.processor';
import {ImportReminderService} from './import-reminder.service';

/** The Home to-do and the monthly email that remind an owner to import a statement for an imported-files account. */
@Module({
	imports: [BullModule.registerQueue({name: IMPORT_REMINDER_QUEUE}), EmailModule],
	providers: [ImportReminderService, ImportReminderProcessor],
	controllers: [ImportReminderController],
})
export class ImportRemindersModule {}
