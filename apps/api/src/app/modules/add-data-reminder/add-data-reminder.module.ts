import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';

import {ADD_DATA_REMINDER_QUEUE} from './add-data-reminder-queue.constants';
import {AddDataReminderProcessor} from './add-data-reminder.processor';
import {AddDataReminderService} from './add-data-reminder.service';
import {AddDataReminderController} from './api/add-data-reminder.controller';

@Module({
	imports: [
		TypeOrmModule.forFeature([Account, BankAccount, BankConnection]),
		BullModule.registerQueue({name: ADD_DATA_REMINDER_QUEUE}),
		EmailModule,
	],
	providers: [AddDataReminderService, AddDataReminderProcessor],
	controllers: [AddDataReminderController],
})
export class AddDataReminderModule {}
