import {Module} from '@nestjs/common';

import {ErrorTrackingModule} from '@core/error-tracking/error-tracking.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {OperatorSettingsModule} from '@core/operator-settings/operator-settings.module';
import {RateLimitModule} from '@core/rate-limit/rate-limit.module';
import {AccountModule} from '@modules/account/account.module';
import {AuthModule} from '@modules/auth/auth.module';
import {ExampleAccountModule} from '@modules/example-account/example-account.module';

import {DemoController} from './api/demo.controller';
import {DemoStartLimitService} from './demo-start-limit.service';
import {DemoService} from './demo.service';

@Module({
	imports: [
		ErrorTrackingModule,
		OperatorAlertModule,
		OperatorSettingsModule,
		RateLimitModule,
		AccountModule,
		AuthModule,
		ExampleAccountModule,
	],
	providers: [DemoService, DemoStartLimitService],
	controllers: [DemoController],
})
export class DemoModule {}
