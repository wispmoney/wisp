import {Logger} from '@nestjs/common';
import {Queue} from 'bullmq';

import {ConfigurationService} from '@core/config/config.service';

export type RepeatingJob = {
	schedulerId: string;
	jobName: string;
} & ({everyMs: number} | {pattern: string});

type BootstrapJobSchedulerOptions = {
	enabled: boolean;
	configurationService: ConfigurationService;
	logger: Logger;
};

export async function bootstrapJobScheduler(
	queue: Queue,
	job: RepeatingJob,
	{enabled, configurationService, logger}: BootstrapJobSchedulerOptions,
): Promise<boolean> {
	const {schedulerId, jobName} = job;
	if (configurationService.get('NODE_ENV') === 'test') return false;
	try {
		if (!enabled) {
			await queue.removeJobScheduler(schedulerId);
			return false;
		}
		await queue.upsertJobScheduler(
			schedulerId,
			'pattern' in job ? {pattern: job.pattern, tz: 'UTC'} : {every: job.everyMs},
			{
				name: jobName,
				data: {},
				opts: {attempts: 1, removeOnComplete: true, removeOnFail: {age: 86_400, count: 100}},
			},
		);
		return true;
	} catch (error) {
		const errorName = error instanceof Error && error.name.length > 0 ? error.name : 'UnknownError';
		logger.warn(`Job scheduler ${schedulerId} could not be ${enabled ? 'installed' : 'removed'}: ${errorName}`);
		return false;
	}
}
