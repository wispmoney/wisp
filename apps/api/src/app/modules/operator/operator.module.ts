import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {OperatorSettingsModule} from '@core/operator-settings/operator-settings.module';
import {AccountModule} from '@modules/account/account.module';
import {WebVitalsModule} from '@modules/web-vitals/web-vitals.module';

import {OperatorController} from './api/operator.controller';
import {OperatorChange} from './operator-change.entity';
import {OperatorControlsService} from './operator-controls.service';
import {OperatorPanelsService} from './operator-panels.service';
import {OperatorStatsService} from './operator-stats.service';
import {OperatorGuard} from './operator.guard';

@Module({
	imports: [TypeOrmModule.forFeature([OperatorChange]), AccountModule, WebVitalsModule, OperatorSettingsModule],
	providers: [OperatorStatsService, OperatorControlsService, OperatorPanelsService, OperatorGuard],
	controllers: [OperatorController],
})
export class OperatorModule {}
