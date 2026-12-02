import {Controller, Get, UseGuards} from '@nestjs/common';
import type {OperatorStats, OperatorWebVitals} from '@wisp/contracts';

import {WebVitalsService} from '@modules/web-vitals/web-vitals.service';

import {OperatorStatsService} from './operator-stats.service';
import {OperatorGuard} from './operator.guard';

@Controller('operator')
@UseGuards(OperatorGuard)
export class OperatorController {
	constructor(
		private readonly statsService: OperatorStatsService,
		private readonly webVitals: WebVitalsService,
	) {}

	@Get('stats')
	stats(): Promise<OperatorStats> {
		return this.statsService.stats();
	}

	@Get('web-vitals')
	webVitalsStats(): Promise<OperatorWebVitals> {
		return this.webVitals.p75ByRoute();
	}
}
