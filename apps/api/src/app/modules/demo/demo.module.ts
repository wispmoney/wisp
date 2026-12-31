import {Module} from '@nestjs/common';

import {ErrorTrackingModule} from '@core/error-tracking/error-tracking.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {OperatorSettingsModule} from '@core/operator-settings/operator-settings.module';
import {AccountModule} from '@modules/account/account.module';
import {AuthModule} from '@modules/auth/auth.module';
import {ExampleAccountModule} from '@modules/example-account/example-account.module';

import {DemoController} from './api/demo.controller';
import {DemoService} from './demo.service';

@Module({
	imports: [
		ErrorTrackingModule,
		OperatorAlertModule,
		OperatorSettingsModule,
		AccountModule,
		AuthModule,
		ExampleAccountModule,
	],
	providers: [DemoService],
	controllers: [DemoController],
})
export class DemoModule {}
