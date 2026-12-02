import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {OperatorSettings} from './operator-settings.entity';
import {OperatorSettingsService} from './operator-settings.service';

@Module({
	imports: [TypeOrmModule.forFeature([OperatorSettings])],
	providers: [OperatorSettingsService],
	exports: [OperatorSettingsService],
})
export class OperatorSettingsModule {}
