import {OnWorkerEvent, Processor, WorkerHost} from '@nestjs/bullmq';
import {Logger} from '@nestjs/common';
import {Job} from 'bullmq';

import {BUILD_DATA_EXPORT_JOB, DATA_EXPORT_QUEUE, REMOVE_EXPIRED_DATA_EXPORTS_JOB} from './data-export-queue.constants';
import {DataExportJobData, DataExportService} from './data-export.service';

@Processor(DATA_EXPORT_QUEUE)
export class DataExportProcessor extends WorkerHost {
	private readonly logger = new Logger(DataExportProcessor.name);

	constructor(private readonly dataExportService: DataExportService) {
		super();
	}

	async process(job: Job<DataExportJobData>): Promise<void> {
		if (job.name === BUILD_DATA_EXPORT_JOB) await this.dataExportService.build(job.data.exportId);
		if (job.name === REMOVE_EXPIRED_DATA_EXPORTS_JOB) await this.dataExportService.removeExpired();
	}

	@OnWorkerEvent('failed')
	async onFailed(job: Job<DataExportJobData> | undefined, error: Error): Promise<void> {
		if (!job || job.name !== BUILD_DATA_EXPORT_JOB || job.attemptsMade < (job.opts.attempts ?? 1)) return;
		this.logger.error(`A data export failed to build: ${error.name}`);
		await this.dataExportService.markFailed(job.data.exportId);
	}
}
