import {Body, Controller, HttpCode, Post, Req, UseFilters} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {type DemoStart, type DemoStartRequest, demoStartRequestSchema} from '@wisp/contracts';
import type {Request} from 'express';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Public} from '@modules/auth/decorators/public.decorator';

import {DemoService} from '../demo.service';
import {DemoLimitFilter} from './demo-limit.filter';

@Controller('demo')
export class DemoController {
	constructor(private readonly demos: DemoService) {}

	@Public()
	@Post()
	@HttpCode(200)
	@UseFilters(DemoLimitFilter)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	start(
		@Body(new ZodValidationPipe(demoStartRequestSchema)) body: DemoStartRequest,
		@Req() request: Request,
	): Promise<DemoStart> {
		return this.demos.start(body, request);
	}
}
