import {Module} from '@nestjs/common';

import {EmailModule} from '@core/email/email.module';

import {ComputerLinkController} from './api/computer-link.controller';
import {ComputerLinkService} from './computer-link.service';

@Module({
	imports: [EmailModule],
	providers: [ComputerLinkService],
	controllers: [ComputerLinkController],
})
export class ComputerLinkModule {}
