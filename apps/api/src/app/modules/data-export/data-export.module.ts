import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {AccountModule} from '@modules/account/account.module';

import {DataExportController} from './api/data-export.controller';
import {DATA_EXPORT_QUEUE} from './data-export-queue.constants';
import {DataExport} from './data-export.entity';
import {DataExportProcessor} from './data-export.processor';
import {DataExportService} from './data-export.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([DataExport]),
		BullModule.registerQueue({name: DATA_EXPORT_QUEUE}),
		AccountModule,
		EmailModule,
	],
	providers: [DataExportService, DataExportProcessor],
	controllers: [DataExportController],
})
export class DataExportModule {}
