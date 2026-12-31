import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';

import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {APP_TIME_ZONE} from '@core/time/app-time-zone';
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

import {getApp, registeredQueues} from '../setup/e2e.setup';
import {runJob, waitForIdleQueue} from './job-utils';
import {TestOwner, createOwner} from './owner';

export async function jobsNamingAccount(accountId: string) {
	const naming: string[] = [];
	for (const queue of registeredQueues()) {
		for (const job of await queue.getJobs()) {
			if (`${job.id} ${JSON.stringify(job.data)}`.includes(accountId))
				naming.push(`${queue.name}: ${await job.getState()}`);
		}
	}
	return naming.sort();
}

export function createOwnerWithFailingSync() {
	const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
	return createOwner({
		bankData: [
			{syncedAt: hoursAgo(25), syncStatus: 'FAILED', consentValidUntil: hoursAgo(-90 * 24), accounts: [{}]},
		],
	});
}

export async function alertFailingSyncs() {
	await getApp().get(BankConnectionAlertService).scan(pushAlertDeliveryTime(new Date(), APP_TIME_ZONE));
	await waitForIdleQueue(EMAIL_QUEUE);
	await waitForIdleQueue(PUSH_NOTIFICATION_QUEUE);
}

export async function failCategoryFollowUp(accountId: string) {
	await expect(
		runJob({
			queue: BANK_TRANSACTION_CATEGORIZATION_QUEUE,
			job: APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
			data: {accountId, merchantKey: 'example shop', transactionIds: [randomUUID()], undoId: 'not-a-uuid'},
			attempts: 1,
		}),
	).rejects.toThrow('ended failed');
}

export function queueMerchantSiteCheck(accountId: string) {
	const queue = getApp().get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE));
	return queue.add(CHECK_MERCHANT_SITES_JOB, {accountId}, {jobId: `sites-${accountId}`, delay: 3_600_000});
}

export function askForReminder({agent}: TestOwner) {
	return agent.put('/accounts/me/add-data-reminder').expect(200);
}
