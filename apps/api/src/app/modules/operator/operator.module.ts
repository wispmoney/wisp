import {Module} from '@nestjs/common';

import {AccountModule} from '@modules/account/account.module';
import {WebVitalsModule} from '@modules/web-vitals/web-vitals.module';

import {OperatorStatsService} from './operator-stats.service';
import {OperatorController} from './operator.controller';
import {OperatorGuard} from './operator.guard';

@Module({
	imports: [AccountModule, WebVitalsModule],
	providers: [OperatorStatsService, OperatorGuard],
	controllers: [OperatorController],
})
export class OperatorModule {}
