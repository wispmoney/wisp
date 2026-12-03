import {Processor, WorkerHost} from '@nestjs/bullmq';

import {WEB_VITALS_QUEUE} from '@core/queue/queue.constants';

import {WebVitalsService} from './web-vitals.service';

@Processor(WEB_VITALS_QUEUE)
export class WebVitalsCleanupProcessor extends WorkerHost {
	constructor(private readonly webVitalsService: WebVitalsService) {
		super();
	}

	async process(): Promise<void> {
		await this.webVitalsService.deleteOld();
	}
}
