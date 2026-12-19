import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';

import {BANK_TRANSACTION_CATEGORIZATION_QUEUE, CATEGORIZE_BANK_TRANSACTIONS_JOB} from '@core/queue/queue.constants';

import {getApp} from '../../setup/e2e.setup';

describe('Queues between tests', () => {
	const queue = () => getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

	it('a test can leave a job waiting for a retry', async () => {
		await queue().add(CATEGORIZE_BANK_TRANSACTIONS_JOB, {}, {delay: 60_000});
		expect(await queue().getDelayedCount()).toBe(1);
	});

	it('the next test starts with no job left from the one before', async () => {
		expect(await queue().getJobCounts('waiting', 'prioritized', 'delayed', 'active')).toEqual({
			waiting: 0,
			prioritized: 0,
			delayed: 0,
			active: 0,
		});
	});
});
