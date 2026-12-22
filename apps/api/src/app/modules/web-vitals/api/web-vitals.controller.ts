import {Body, Controller, HttpCode, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {type WebVitalsReport, webVitalsReportSchema} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';

import {WebVitalsService} from '../web-vitals.service';

@Controller('web-vitals')
export class WebVitalsController {
	constructor(private readonly webVitals: WebVitalsService) {}

	@Post()
	@HttpCode(204)
	@Throttle({default: {limit: 30, ttl: minutes(1)}})
	async report(@Body(new ZodValidationPipe(webVitalsReportSchema)) report: WebVitalsReport): Promise<void> {
		await this.webVitals.record(report);
	}
}
