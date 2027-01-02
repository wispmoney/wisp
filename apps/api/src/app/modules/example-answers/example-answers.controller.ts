import {Controller, Get, Req, Res} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {Request, Response} from 'express';
import {promisify} from 'node:util';
import {gunzip} from 'node:zlib';

import {EXAMPLE_ANSWERS_PATH} from '@core/cors/cors-origins';
import {Public} from '@modules/auth/decorators/public.decorator';

import {ExampleAnswersService} from './example-answers.service';

const decompress = promisify(gunzip);

@Controller(EXAMPLE_ANSWERS_PATH)
export class ExampleAnswersController {
	constructor(private readonly answers: ExampleAnswersService) {}

	@Public()
	@Get()
	@Throttle({default: {limit: 30, ttl: minutes(1)}})
	async get(@Req() request: Request, @Res() response: Response): Promise<void> {
		const answers = await this.answers.latest();
		if (!answers) {
			response.status(503).set({'Cache-Control': 'no-store', 'Retry-After': '10'}).end();
			return;
		}
		response.type('json').vary('Accept-Encoding').set('Cache-Control', 'public, max-age=300');
		if (!request.acceptsEncodings('gzip')) {
			response.send(await decompress(answers));
			return;
		}
		response.set('Content-Encoding', 'gzip').send(answers);
	}
}
