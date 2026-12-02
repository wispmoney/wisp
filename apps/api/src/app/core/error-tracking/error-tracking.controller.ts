import {Controller, Get} from '@nestjs/common';
import type {ErrorTrackingConfig} from '@wisp/contracts';

import {ConfigurationService} from '@core/config/config.service';
import {Public} from '@modules/auth/decorators/public.decorator';

@Controller('error-tracking')
export class ErrorTrackingController {
	constructor(private readonly config: ConfigurationService) {}

	/** Read by the web app at start, so one web image reports to whichever tracker its server names. */
	@Get()
	@Public()
	webConfig(): ErrorTrackingConfig {
		return {dsn: this.config.get('BUGSINK_WEB_DSN') ?? null};
	}
}
