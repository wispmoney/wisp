import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';

import {EmailModule} from '@core/email/email.module';

import {ImportReminderController} from './api/import-reminder.controller';
import {IMPORT_REMINDER_QUEUE} from './import-reminder-queue.constants';
import {ImportReminderProcessor} from './import-reminder.processor';
import {ImportReminderService} from './import-reminder.service';

@Module({
	imports: [BullModule.registerQueue({name: IMPORT_REMINDER_QUEUE}), EmailModule],
	providers: [ImportReminderService, ImportReminderProcessor],
	controllers: [ImportReminderController],
})
export class ImportRemindersModule {}
