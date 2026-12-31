import {MailerService} from '@nestjs-modules/mailer';
import {Queue} from 'bullmq';

import {SEND_EMAIL_JOB} from '@core/queue/queue.constants';

import {everyAccountIsReal} from '../../../../test/fixtures/demo-locks.fixture';
import {EmailService} from './email.service';

describe('EmailService', () => {
	it('tags queued email jobs with their account ID', async () => {
		const emailQueue = {add: jest.fn().mockResolvedValue(undefined)};
		const service = new EmailService(emailQueue as unknown as Queue, {} as MailerService, everyAccountIsReal());

		await service.send({to: 'account@test.com', subject: 'Subject'}, 'account-id');

		expect(emailQueue.add).toHaveBeenCalledWith(
			SEND_EMAIL_JOB,
			{to: 'account@test.com', subject: 'Subject', accountId: 'account-id'},
			undefined,
		);
	});

	it('retains jobs with a stable ID for idempotent enqueue retries', async () => {
		const emailQueue = {add: jest.fn().mockResolvedValue(undefined)};
		const service = new EmailService(emailQueue as unknown as Queue, {} as MailerService, everyAccountIsReal());

		await service.send({to: 'user@example.test', subject: 'Subject'}, 'account-id', 'alert-episode-id');

		expect(emailQueue.add).toHaveBeenCalledWith(
			SEND_EMAIL_JOB,
			{to: 'user@example.test', subject: 'Subject', accountId: 'account-id'},
			{jobId: 'alert-episode-id', removeOnComplete: {age: 604_800}, removeOnFail: {age: 604_800}},
		);
	});
});
