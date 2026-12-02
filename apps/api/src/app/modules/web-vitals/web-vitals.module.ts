import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {WebVitalsController} from './api/web-vitals.controller';
import {WebVitalSample} from './web-vital-sample.entity';
import {WebVitalsService} from './web-vitals.service';

@Module({
	imports: [TypeOrmModule.forFeature([WebVitalSample])],
	providers: [WebVitalsService],
	controllers: [WebVitalsController],
	exports: [WebVitalsService],
})
export class WebVitalsModule {}
