import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Logger} from '@nestjs/common';

import {safeErrorName} from '@core/errors/safe-error-name';

import {EXAMPLE_ANSWERS_QUEUE} from './example-answers-queue.constants';
import {ExampleAnswersService} from './example-answers.service';

@Processor(EXAMPLE_ANSWERS_QUEUE)
export class ExampleAnswersProcessor extends WorkerHost {
	private readonly logger = new Logger(ExampleAnswersProcessor.name);

	constructor(private readonly answers: ExampleAnswersService) {
		super();
	}

	async process(): Promise<void> {
		try {
			await this.answers.prepareIfDue();
		} catch (error) {
			this.logger.warn(`The public site's answers could not be prepared: ${safeErrorName(error)}`);
			throw error;
		}
	}
}
