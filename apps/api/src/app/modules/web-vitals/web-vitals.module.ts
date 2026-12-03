import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {WEB_VITALS_QUEUE} from '@core/queue/queue.constants';

import {WebVitalsController} from './api/web-vitals.controller';
import {WebVitalSample} from './web-vital-sample.entity';
import {WebVitalsCleanupProcessor} from './web-vitals-cleanup.processor';
import {WebVitalsService} from './web-vitals.service';

@Module({
	imports: [TypeOrmModule.forFeature([WebVitalSample]), BullModule.registerQueue({name: WEB_VITALS_QUEUE})],
	providers: [WebVitalsService, WebVitalsCleanupProcessor],
	controllers: [WebVitalsController],
	exports: [WebVitalsService],
})
export class WebVitalsModule {}
