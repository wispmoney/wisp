import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';

import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';
import {MERCHANT_LOGO_QUEUE} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';

import {clearQueues, getApp} from '../../setup/e2e.setup';

describe('Clearing queues between tests', () => {
	it('removes jobs scheduled for later from every queue', async () => {
		const queues = [BANK_TRANSACTION_CATEGORIZATION_QUEUE, MERCHANT_LOGO_QUEUE].map((name) =>
			getApp().get<Queue>(getQueueToken(name)),
		);
		await Promise.all(queues.map((queue) => queue.add(CATEGORIZE_BANK_TRANSACTIONS_JOB, {}, {delay: 60_000})));
		expect(await Promise.all(queues.map((queue) => queue.getDelayedCount()))).toEqual([1, 1]);

		await clearQueues();

		expect(
			await Promise.all(queues.map((queue) => queue.getJobCounts('waiting', 'prioritized', 'delayed', 'active'))),
		).toEqual([
			{waiting: 0, prioritized: 0, delayed: 0, active: 0},
			{waiting: 0, prioritized: 0, delayed: 0, active: 0},
		]);
	});
});
