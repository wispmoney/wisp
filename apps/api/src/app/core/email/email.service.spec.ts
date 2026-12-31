import {Queue} from 'bullmq';

import {SEND_EMAIL_JOB} from '@core/queue/queue.constants';

import {everyAccountIsReal} from '../../../../test/fixtures/demo-locks.fixture';
import type {EmailDeliveryService} from './email-delivery.service';
import {EmailService} from './email.service';

describe('EmailService', () => {
	it('tags queued email jobs with their account ID', async () => {
		const emailQueue = {add: jest.fn().mockResolvedValue(undefined)};
		const service = new EmailService(
			emailQueue as unknown as Queue,
			{} as EmailDeliveryService,
			everyAccountIsReal(),
		);

		await service.send({to: 'account@test.com', subject: 'Subject'}, 'account-id');

		expect(emailQueue.add).toHaveBeenCalledWith(
			SEND_EMAIL_JOB,
			{to: 'account@test.com', subject: 'Subject', accountId: 'account-id'},
			undefined,
		);
	});

	it('retains jobs with a stable ID for idempotent enqueue retries', async () => {
		const emailQueue = {add: jest.fn().mockResolvedValue(undefined)};
		const service = new EmailService(
			emailQueue as unknown as Queue,
			{} as EmailDeliveryService,
			everyAccountIsReal(),
		);

		await service.send({to: 'user@example.test', subject: 'Subject'}, 'account-id', 'alert-episode-id');

		expect(emailQueue.add).toHaveBeenCalledWith(
			SEND_EMAIL_JOB,
			{to: 'user@example.test', subject: 'Subject', accountId: 'account-id'},
			{jobId: 'alert-episode-id', removeOnComplete: {age: 604_800}, removeOnFail: {age: 604_800}},
		);
	});

	it('queues an operator alert without an address, and forgets a failed one so it can be queued again', async () => {
		const emailQueue = {add: jest.fn().mockResolvedValue(undefined)};
		const service = new EmailService(
			emailQueue as unknown as Queue,
			{} as EmailDeliveryService,
			everyAccountIsReal(),
		);

		await service.sendToOperator({subject: 'Subject', text: 'Text'}, 'alert-id');

		expect(emailQueue.add).toHaveBeenCalledWith(
			SEND_EMAIL_JOB,
			{subject: 'Subject', text: 'Text'},
			{jobId: 'alert-id', removeOnComplete: {age: 604_800}, removeOnFail: true},
		);
	});
});
