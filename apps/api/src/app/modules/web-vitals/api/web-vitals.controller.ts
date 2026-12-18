import {Body, Controller, HttpCode, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';

import {WebVitalsService} from '../web-vitals.service';
import {WebVitalsReportDto} from './web-vitals-report.dto';

@Controller('web-vitals')
export class WebVitalsController {
	constructor(private readonly webVitals: WebVitalsService) {}

	@Post()
	@HttpCode(204)
	@Throttle({default: {limit: 30, ttl: minutes(1)}})
	async report(@Body() dto: WebVitalsReportDto): Promise<void> {
		await this.webVitals.record(dto);
	}
}
