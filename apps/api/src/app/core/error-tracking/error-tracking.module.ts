import {Module} from '@nestjs/common';

import {ErrorTrackingController} from './error-tracking.controller';
import {ErrorTrackingService} from './error-tracking.service';

@Module({
	providers: [ErrorTrackingService],
	controllers: [ErrorTrackingController],
	exports: [ErrorTrackingService],
})
export class ErrorTrackingModule {}
