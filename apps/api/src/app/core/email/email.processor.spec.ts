import {MailerService} from '@nestjs-modules/mailer';
import {Job, Queue} from 'bullmq';

import {everyAccountIsReal} from '../../../../test/fixtures/demo-locks.fixture';
import {EmailProcessor} from './email.processor';
import {EmailJobData, EmailService} from './email.service';

describe('EmailProcessor', () => {
	it('does not pass queue account metadata to the mailer', async () => {
		const mailerService = {sendMail: jest.fn().mockResolvedValue(undefined)};
		const processor = new EmailProcessor(
			new EmailService({} as Queue, mailerService as unknown as MailerService, everyAccountIsReal()),
		);
		const job = {
			data: {
				to: 'account@test.com',
				subject: 'Subject',
				accountId: 'account-id',
			},
		} as Job<EmailJobData>;

		await processor.process(job);

		expect(mailerService.sendMail).toHaveBeenCalledWith(
			expect.objectContaining({to: 'account@test.com', subject: 'Subject'}),
		);
		expect(mailerService.sendMail).not.toHaveBeenCalledWith(expect.objectContaining({accountId: 'account-id'}));
	});
});
