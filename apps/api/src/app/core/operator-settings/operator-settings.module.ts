import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {OperatorSettings} from './operator-settings.entity';
import {OperatorSettingsService} from './operator-settings.service';
import {SupportBannerController} from './support-banner.controller';

@Module({
	imports: [TypeOrmModule.forFeature([OperatorSettings])],
	providers: [OperatorSettingsService],
	controllers: [SupportBannerController],
	exports: [OperatorSettingsService],
})
export class OperatorSettingsModule {}
