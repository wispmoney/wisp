import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';

import {getApp} from '../setup/e2e.setup';
import {waitFor} from './wait-utils';

const JOB_TIMEOUT_MS = 20_000;

export type JobRef = {queue: string; job: string; data?: object; attempts?: number};

export async function runJob({queue, job: name, data = {}, attempts}: JobRef): Promise<void> {
	const job = await getApp()
		.get<Queue>(getQueueToken(queue))
		.add(name, data, {removeOnComplete: 100, removeOnFail: 100, ...(attempts && {attempts})});
	const state = await waitFor(
		() => job.getState(),
		(current) => current === 'completed' || current === 'failed',
		JOB_TIMEOUT_MS,
	);
	if (state !== 'completed') throw new Error(`The ${name} job ended ${state}.`);
}

export async function waitForIdleQueue(name: string): Promise<void> {
	const queue = getApp().get<Queue>(getQueueToken(name));
	await waitFor(
		() => queue.getJobCounts('active', 'waiting', 'prioritized', 'delayed'),
		(counts) => Object.values(counts).every((count) => count === 0),
	);
}
