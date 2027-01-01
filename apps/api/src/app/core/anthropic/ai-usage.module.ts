import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {DemoLocksModule} from '@core/demo/demo-locks.module';

import {AiUsageRecord} from './ai-usage-record.entity';
import {AiUsageRecorder} from './ai-usage-recorder.service';
import {ClaudeCalls} from './claude-calls.service';

@Module({
	imports: [TypeOrmModule.forFeature([AiUsageRecord]), DemoLocksModule],
	providers: [AiUsageRecorder, ClaudeCalls],
	exports: [ClaudeCalls],
})
export class AiUsageModule {}
