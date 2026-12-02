import {Controller, Get, UseGuards} from '@nestjs/common';
import type {OperatorStats} from '@wisp/contracts';

import {OperatorStatsService} from './operator-stats.service';
import {OperatorGuard} from './operator.guard';

@Controller('operator')
@UseGuards(OperatorGuard)
export class OperatorController {
	constructor(private readonly statsService: OperatorStatsService) {}

	@Get('stats')
	stats(): Promise<OperatorStats> {
		return this.statsService.stats();
	}
}
