import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {In, Repository} from 'typeorm';

import {BankConnection} from '@modules/banking/bank-connection.entity';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
	SYNC_BANK_CONNECTION_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {OPERATOR_ALERT_E2E_EMAIL, enableOperatorAlertsE2e, getApp} from '../../setup/e2e.setup';
import {BankProvider, connectBank, finishedSyncs, mockBankProvider, synchronizeDue} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {runJob} from '../../utils/job-utils';
import {waitFor} from '../../utils/wait-utils';

enableOperatorAlertsE2e();

const DISPATCH_JOB = {queue: BANK_CONNECTION_SYNC_QUEUE, job: DISPATCH_BANK_CONNECTION_SYNCS_JOB};
const syncJobId = (connectionId: string) => `bank-connection-sync-${connectionId}`;

describe('Bank sync runs', () => {
	let provider: BankProvider;
	let connectionRows: BankingRepositories['connectionRows'];
	let accountRows: BankingRepositories['accountRows'];
	let syncRuns: BankingRepositories['syncRuns'];

	beforeAll(() => {
		({connectionRows, accountRows, syncRuns} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	function operatorEmails() {
		return EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
	}

	function failJobWrites(failingConnectionId: string): Map<string, string> {
		const statusesWhenAdded = new Map<string, string>();
		const send = Redis.prototype.sendCommand;
		jest.spyOn(Redis.prototype, 'sendCommand').mockImplementation(function (this: Redis, command, stream) {
			const written = command.args.map(String).join(' ');
			const connectionId = /bank-connection-sync-([0-9a-f-]{36})/.exec(written)?.[1];
			const adds = command.name.startsWith('eval') && written.includes(SYNC_BANK_CONNECTION_JOB);
			if (!adds || !connectionId) return send.call(this, command, stream);
			if (connectionId === failingConnectionId) {
				command.reject(new Error('Redis unavailable'));
				return command.promise;
			}
			return connectionRows.findOneByOrFail({id: connectionId}).then(({syncStatus}) => {
				if (!statusesWhenAdded.has(connectionId)) statusesWhenAdded.set(connectionId, syncStatus);
				return send.call(this, command, stream);
			});
		});
		return statusesWhenAdded;
	}

	it('reconciles bank account activity from the provider account set', async () => {
		const {connection, bankAccounts, sessionId} = await connectBank(provider, {
			accounts: [{}, {}, {isActive: false}],
		});
		provider.accountIdsBySession.set(sessionId, [
			bankAccounts[0].providerAccountId,
			bankAccounts[2].providerAccountId,
		]);

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({status: 'SUCCEEDED'});
		expect(await accountRows.findOneBy({id: bankAccounts[0].id})).toMatchObject({
			isActive: true,
		});
		expect(await accountRows.findOneBy({id: bankAccounts[1].id})).toMatchObject({
			isActive: false,
		});
		expect(await accountRows.findOneBy({id: bankAccounts[2].id})).toMatchObject({
			isActive: true,
		});
	});

	it('preserves bank account activity when the provider account set is unavailable', async () => {
		const {connection, bankAccounts} = await connectBank(provider, {accounts: [{}, {isActive: false}]});
		provider.getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable'));

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({
			status: 'PARTIAL',
		});
		expect(await accountRows.findOneBy({id: bankAccounts[0].id})).toMatchObject({
			isActive: true,
		});
		expect(await accountRows.findOneBy({id: bankAccounts[1].id})).toMatchObject({
			isActive: false,
		});
	});

	it('dispatches every due connection past one that cannot be queued, writing QUEUED before its job', async () => {
		const longAgo = new Date('2001-01-01T00:00:00.000Z');
		const due = await Promise.all(
			['failing', 'queued', 'owned'].map(async () => {
				const {connection} = await connectBank(provider);
				await connectionRows.update(connection.id, {nextSyncAt: longAgo, syncStatus: 'SUCCEEDED'});
				return connection.id;
			}),
		);
		const [failing, queued, owned] = due;
		const queue = getApp().get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		const ownedJob = await queue.add(
			SYNC_BANK_CONNECTION_JOB,
			{connectionId: owned},
			{jobId: syncJobId(owned), delay: 60 * 60 * 1000},
		);
		const statusesWhenAdded = failJobWrites(failing);

		await runJob(DISPATCH_JOB);

		await finishedSyncs(queued);
		expect(statusesWhenAdded.get(queued)).toBe('QUEUED');
		expect(await syncRuns.countBy({bankConnection: {id: In([failing, owned])}})).toBe(0);
		expect(await queue.getJob(syncJobId(failing))).toBeUndefined();
		expect(await connectionRows.findOneByOrFail({id: failing})).toMatchObject({
			syncStatus: 'QUEUED',
			nextSyncAt: longAgo,
		});
		expect(await ownedJob.getState()).toBe('delayed');
		expect(await connectionRows.findOneByOrFail({id: owned})).toMatchObject({syncStatus: 'SUCCEEDED'});
	});

	it('sends the operator nothing when a scheduled run fails for one connection only', async () => {
		const {connection, sessionId} = await connectBank(provider);
		provider.getSessionAccounts.mockImplementation(async (requested) => {
			if (requested === sessionId) throw new EnableBankingClientError('UNAUTHORIZED_ACCESS', 401);
			return {status: 'AUTHORIZED', accountIds: provider.accountIdsBySession.get(requested) ?? []};
		});
		const before = await operatorEmails();

		await runJob(DISPATCH_JOB);

		await waitFor(
			() => connectionRows.findOneByOrFail({id: connection.id}),
			(saved) => saved.syncStatus === 'FAILED',
		);
		const queue = getApp().get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		await waitFor(
			() => queue.getJobCountByTypes('active', 'waiting', 'prioritized'),
			(unfinished) => unfinished === 0,
		);
		expect(await operatorEmails()).toEqual(before);
	});

	it('emails the operator once a day when a scheduled run fails as a whole', async () => {
		const outage = `ExampleDatabaseOutage${randomUUID().slice(0, 8)}`;
		jest.spyOn(
			getApp().get<Repository<BankConnection>>(getRepositoryToken(BankConnection)),
			'createQueryBuilder',
		).mockImplementation(() => {
			throw Object.assign(new Error('connect ECONNREFUSED'), {name: outage});
		});
		const outageEmails = async () => (await operatorEmails()).filter(({Snippet}) => Snippet.includes(outage));

		await Promise.all(
			Array.from({length: 2}, () => expect(runJob(DISPATCH_JOB)).rejects.toThrow('ended failed')),
		);

		const emails = await outageEmails();
		expect(emails).toHaveLength(1);
		const [email] = emails;
		expect(email).toMatchObject({Subject: 'Wisp: scheduled bank sync failed'});
		expect(email.Snippet).not.toContain('ECONNREFUSED');
	});
});
