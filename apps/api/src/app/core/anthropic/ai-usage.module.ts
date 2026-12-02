import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {AiUsageRecord} from './ai-usage-record.entity';
import {AiUsageRecorder} from './ai-usage-recorder.service';

@Module({
	imports: [TypeOrmModule.forFeature([AiUsageRecord])],
	providers: [AiUsageRecorder],
	exports: [AiUsageRecorder],
})
export class AiUsageModule {}
