import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailJobData, EmailService} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {REDIS} from '@core/redis/redis.constants';
import {APP_TIME_ZONE} from '@core/time/app-time-zone';
import {ACCOUNT_DELETED_EMAIL_SUBJECT} from '@modules/account/account-deletion.service';
import {accountRedisKeys} from '@modules/account/account-redis-keys';
import {Account} from '@modules/account/account.entity';
import {ADD_DATA_REMINDER_QUEUE} from '@modules/add-data-reminder/add-data-reminder-queue.constants';
import {AfterAnswerService} from '@modules/auth/services/after-answer.service';
import {BankConnectionAlertService} from '@modules/banking/alerts/bank-connection-alert.service';
import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
} from '@modules/banking/categorization/categorization-queue.constants';
import {
	CHECK_MERCHANT_SITES_JOB,
	MERCHANT_LOGO_QUEUE,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {pushAlertDeliveryTime} from '@modules/notifications/push-alert-hours';
import {PUSH_NOTIFICATION_QUEUE} from '@modules/notifications/push-notification-queue.constants';

import {enableWebPushE2e, getApp, registeredQueues, webOrigin} from '../../setup/e2e.setup';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {TestOwner, createOwner} from '../../utils/owner';
import {waitForLocks} from '../../utils/wait-utils';

enableWebPushE2e();

async function jobsNamingAccount(accountId: string) {
	const naming: string[] = [];
	for (const queue of registeredQueues()) {
		for (const job of await queue.getJobs()) {
			if (`${job.id} ${JSON.stringify(job.data)}`.includes(accountId))
				naming.push(`${queue.name}: ${await job.getState()}`);
		}
	}
	return naming.sort();
}

function createOwnerWithFailingSync() {
	const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
	return createOwner({
		bankData: [
			{syncedAt: hoursAgo(25), syncStatus: 'FAILED', consentValidUntil: hoursAgo(-90 * 24), accounts: [{}]},
		],
	});
}

async function alertFailingSyncs() {
	await getApp().get(BankConnectionAlertService).scan(pushAlertDeliveryTime(new Date(), APP_TIME_ZONE));
	await waitForIdleQueue(EMAIL_QUEUE);
	await waitForIdleQueue(PUSH_NOTIFICATION_QUEUE);
}

async function failCategoryFollowUp(accountId: string) {
	await expect(
		runJob({
			queue: BANK_TRANSACTION_CATEGORIZATION_QUEUE,
			job: APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
			data: {accountId, merchantKey: 'example shop', transactionIds: [randomUUID()], undoId: 'not-a-uuid'},
			attempts: 1,
		}),
	).rejects.toThrow('ended failed');
}

function queueMerchantSiteCheck(accountId: string) {
	const queue = getApp().get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE));
	return queue.add(CHECK_MERCHANT_SITES_JOB, {accountId}, {jobId: `sites-${accountId}`, delay: 3_600_000});
}

function askForReminder({agent}: TestOwner) {
	return agent.put('/accounts/me/add-data-reminder').expect(200);
}

describe('DELETE /accounts/me and queued jobs', () => {
	let app: INestApplication;
	let httpServer: Server;
	let dataSource: DataSource;
	let redis: Redis;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		redis = app.get<Redis>(REDIS);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("removes the deleted account's waiting, finished and failed jobs from every queue, keeps another account's, and sends the farewell", async () => {
		const owner = await createOwnerWithFailingSync();
		const other = await createOwnerWithFailingSync();
		const {id: accountId, credentials, agent} = owner;
		await alertFailingSyncs();
		await failCategoryFollowUp(accountId);
		await askForReminder(owner);
		await queueMerchantSiteCheck(accountId);
		const otherJobs = await jobsNamingAccount(other.id);
		expect(otherJobs).toEqual([`${EMAIL_QUEUE}: completed`, `${PUSH_NOTIFICATION_QUEUE}: completed`]);
		const {email, password} = credentials;
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const emailQueue = app.get<Queue<EmailJobData>>(getQueueToken(EMAIL_QUEUE));
		await emailQueue.pause();
		try {
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send({email})
				.expect(204);
			await app.get(AfterAnswerService).settled();
			expect((await emailQueue.getWaiting()).map(({data}) => data)).toEqual([
				expect.objectContaining({to: email}),
			]);
			expect(await jobsNamingAccount(accountId)).toEqual(
				[
					`${ADD_DATA_REMINDER_QUEUE}: delayed`,
					`${BANK_TRANSACTION_CATEGORIZATION_QUEUE}: failed`,
					`${EMAIL_QUEUE}: completed`,
					`${EMAIL_QUEUE}: waiting`,
					`${MERCHANT_LOGO_QUEUE}: delayed`,
					`${PUSH_NOTIFICATION_QUEUE}: completed`,
				].sort(),
			);

			await agent.delete('/accounts/me').send({password}).expect(204);
			const farewell = `${EMAIL_QUEUE}: waiting`;
			expect(await jobsNamingAccount(accountId)).toEqual([farewell]);
		} finally {
			await emailQueue.resume();
		}

		const sent = await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL);
		expect(sent.map(({Subject}) => Subject)).toEqual([ACCOUNT_DELETED_EMAIL_SUBJECT]);
		expect(await jobsNamingAccount(accountId)).toEqual([]);
		expect(await jobsNamingAccount(other.id)).toEqual(otherJobs);
	}, 30_000);

	it.each([
		{outcome: 'fail', answer: () => Promise.reject(new Error('Synthetic queue failure'))},
		{outcome: 'get no answer', answer: () => new Promise<never>(() => undefined)},
	])(
		'deletes the account when emptying a queue and queueing the farewell email $outcome',
		async ({answer}) => {
			const owner = await createOwner();
			const {id: accountId, credentials, agent} = owner;
			const {email, password} = credentials;
			const {emailChange} = accountRedisKeys(app.get(ConfigurationService), accountId);
			const removeKeys = redis.del.bind(redis) as (...keys: unknown[]) => Promise<number>;
			let refusedRemovals = 0;
			jest.spyOn(redis, 'del').mockImplementation((async (...keys: unknown[]) => {
				if (!keys.includes(emailChange)) return removeKeys(...keys);
				refusedRemovals++;
				throw new Error('Synthetic Redis failure');
			}) as never);
			const send = jest.spyOn(app.get(EmailService), 'send').mockImplementation(answer);

			await askForReminder(owner);
			const pushQueue = app.get<Queue>(getQueueToken(PUSH_NOTIFICATION_QUEUE));
			const readPushJobs = jest.spyOn(pushQueue, 'getJobs').mockImplementationOnce(answer);

			await agent.delete('/accounts/me').send({password}).expect(204);

			expect(refusedRemovals).toBe(1);
			expect(readPushJobs).toHaveBeenCalledTimes(1);
			expect(await jobsNamingAccount(accountId)).toEqual([]);
			expect(send).toHaveBeenCalledTimes(1);
			expect(await dataSource.getRepository(Account).countBy({id: accountId})).toBe(0);
			await agent.get('/accounts/me').expect(401);
			await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email, password})
				.expect(401);
		},
		30_000,
	);

	it('waits for a reminder being asked for, then removes its job', async () => {
		const owner = await createOwner();
		const {password} = owner.credentials;
		const reminders = app.get<Queue>(getQueueToken(ADD_DATA_REMINDER_QUEUE));
		const add = reminders.add.bind(reminders);
		let deletion!: Promise<unknown>;
		jest.spyOn(reminders, 'add').mockImplementationOnce(async (...job) => {
			deletion = owner.agent.delete('/accounts/me').send({password}).expect(204).then();
			await Promise.race([deletion, waitForLocks(dataSource, 1)]);
			return add(...job);
		});

		await owner.agent.put('/accounts/me/add-data-reminder');
		await deletion;
		await waitForIdleQueue(EMAIL_QUEUE);

		expect(await dataSource.getRepository(Account).countBy({id: owner.id})).toBe(0);
		expect(await jobsNamingAccount(owner.id)).toEqual([]);
	}, 30_000);
});
