import {MailerService} from '@nestjs-modules/mailer';
import {Job} from 'bullmq';

import type {DemoLocks} from '@core/demo/demo-locks';

import {configurationWith} from '../../../../test/fixtures/configuration.fixture';
import {EmailDeliveryService} from './email-delivery.service';
import {EmailProcessor} from './email.processor';
import type {EmailJobData} from './email.service';

const DEMO = 'demo-id';

function processorWith(sendMail: jest.Mock): EmailProcessor {
	const ensureRealAccount = (id: string) =>
		id === DEMO ? Promise.reject(new Error('Needs a real account')) : Promise.resolve();
	return new EmailProcessor(
		new EmailDeliveryService(
			{sendMail} as unknown as MailerService,
			{ensureRealAccount} as unknown as DemoLocks,
			configurationWith({OPERATOR_ALERT_EMAIL: 'operator@example.test'}),
		),
	);
}

const job = (data: object) => ({data}) as Job<EmailJobData>;

describe('EmailProcessor', () => {
	it('delivers an account’s email without its account ID', async () => {
		const sendMail = jest.fn().mockResolvedValue(undefined);
		await processorWith(sendMail).process(
			job({to: 'account@test.com', subject: 'Subject', accountId: 'account-id'}),
		);

		expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({to: 'account@test.com', subject: 'Subject'}));
		expect(sendMail).not.toHaveBeenCalledWith(expect.objectContaining({accountId: 'account-id'}));
	});

	it('refuses a queued email about a demo', async () => {
		const sendMail = jest.fn();
		await expect(
			processorWith(sendMail).process(job({to: 'user@example.com', subject: 'Subject', accountId: DEMO})),
		).rejects.toThrow('Needs a real account');
		expect(sendMail).not.toHaveBeenCalled();
	});

	it('delivers an email that names no account only to the operator', async () => {
		const sendMail = jest.fn().mockResolvedValue(undefined);
		await processorWith(sendMail).process(job({to: 'user@example.com', subject: 'Subject', text: 'Text'}));

		expect(sendMail).toHaveBeenCalledTimes(1);
		expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({to: 'operator@example.test', text: 'Text'}));
	});
});
