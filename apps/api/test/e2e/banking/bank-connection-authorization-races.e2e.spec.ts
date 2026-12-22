import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {Logger} from '@nestjs/common';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BANK_CONNECTION_SYNC_QUEUE} from '@modules/banking/sync/banking-sync-queue.constants';

import {getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	answerSession,
	authorizeBank,
	bankSession,
	connectThroughBank,
	connectionsOf,
	finishedSyncs,
	mockBankProvider,
	returnFromBank,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {listenOnLoopback} from '../../utils/http-server';
import {createOwner} from '../../utils/owner';
import {holdRedisCommand} from '../../utils/redis-hold';
import {syncLeaseHeld} from '../../utils/sync-lease';
import {holdRow, waitFor, waitForLocks} from '../../utils/wait-utils';

const tabSession = (sessionId: string) =>
	bankSession(sessionId, [{uid: `account-${sessionId}`, identificationHash: 'hash-two-tabs', currency: 'EUR'}]);

describe('Bank authorizations that overlap', () => {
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

	const connectedSession = async (connectionId: string) =>
		getApp()
			.get(BankingEncryptionService)
			.decrypt((await connectionRows.findOneByOrFail({id: connectionId})).providerSessionId!);

	it('refuses a first authorization that removing the bank cancelled while the bank created its session', async () => {
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		const [pending] = await connectionsOf(ownerId, 'PENDING_AUTHORIZATION');
		await connectThroughBank(agent, provider, tabSession('session-connected-first'));
		const [connected] = await connectionsOf(ownerId, 'AUTHORIZED');
		await finishedSyncs(connected.id);
		await waitFor(
			() => syncLeaseHeld(connected.id),
			(held) => !held,
		);
		provider.createSession.mockImplementationOnce(async () => {
			await agent.delete(`/bank-connections/${connected.id}`).send({confirmation: 'DELETE'}).expect(204);
			return tabSession('session-given-too-late');
		});
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await returnFromBank({state, code: 'late-code'}, 'error');

		expect(warn.mock.calls.map(([message]) => String(message))).toContain(
			'Enable Banking authorization failed: authorization_state_state_superseded',
		);
		expect(await connectionRows.findBy({accountId: ownerId})).toEqual([
			expect.objectContaining({id: pending.id, status: 'CANCELLED', providerSessionId: null}),
		]);
		expect(await accountRows.countBy({providerAccountId: 'account-session-given-too-late'})).toBe(0);
	});

	it('finishes two tabs one after the other into one connection, the second only once the first sync lets go', async () => {
		await listenOnLoopback();
		const dataSource = getApp().get(DataSource);
		const {id: ownerId, agent} = await createOwner();
		const states = [await authorizeBank(agent, provider), await authorizeBank(agent, provider)];
		answerSession(provider, 'first-code', tabSession('session-first'));
		answerSession(provider, 'second-code', tabSession('session-second'));
		let syncing!: () => void;
		const firstSyncStarted = new Promise<void>((resolve) => (syncing = resolve));
		let finishSync!: () => void;
		const firstSyncFinishes = new Promise<void>((resolve) => (finishSync = resolve));
		provider.getSessionAccounts.mockImplementationOnce(async () => {
			syncing();
			await firstSyncFinishes;
			return {status: 'AUTHORIZED', accountIds: ['account-session-first']};
		});
		const redis = getApp().get<Redis>(REDIS);
		const setKey = redis.set.bind(redis) as (...args: unknown[]) => Promise<string | null>;
		const leases = jest.spyOn(redis, 'set');
		const leaseRequests = (key: string) =>
			leases.mock.calls.filter(([requested]) => String(requested).startsWith(`banking:sync:${key}`)).length;
		const callback = (state: string, code: string) =>
			returnFromBank({state, code}, 'connected').then(() => undefined);
		const releaseOwner = await holdRow(dataSource, 'accounts', ownerId);
		const callbacks = [callback(states[0], 'first-code')];
		try {
			await waitForLocks(dataSource, 1);
			callbacks.push(callback(states[1], 'second-code'));
			await waitFor(
				async () => leaseRequests('authorization:'),
				(requests) => requests > 1,
			);
			leases.mockImplementation((async (...args: unknown[]) => {
				if (String(args[0]).startsWith('banking:sync:authorization:')) await firstSyncStarted;
				return setKey(...args);
			}) as typeof redis.set);
			await releaseOwner();
			await firstSyncStarted;
			const [connection] = await connectionsOf(ownerId, 'AUTHORIZED');
			const requestedBefore = leaseRequests(connection.id);
			await waitFor(
				async () => leaseRequests(connection.id),
				(requests) => requests > requestedBefore,
			);
			expect(await connectedSession(connection.id)).toBe('session-first');
			expect(await connectionsOf(ownerId, 'PENDING_AUTHORIZATION')).toHaveLength(1);
		} finally {
			await releaseOwner();
			finishSync();
			await Promise.all(callbacks);
		}

		const connections = await connectionRows.findBy({accountId: ownerId});
		expect(connections.map(({status}) => status)).toEqual(['AUTHORIZED']);
		expect(await connectedSession(connections[0].id)).toBe('session-second');
	});

	it('queues the first sync only once the authorization is saved and its lease released', async () => {
		await listenOnLoopback();
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		const [{id: connectionId}] = await connectionsOf(ownerId, 'PENDING_AUTHORIZATION');
		answerSession(provider, 'code', tabSession('session-queued-last'));
		const queue = getApp().get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		const added = jest.fn();
		queue.on('waiting', added);
		const release = holdRedisCommand('eval', (args) => args.includes(`banking:sync:${connectionId}`));
		const authorized = returnFromBank({state, code: 'code'}, 'connected').then(() => undefined);
		try {
			await release.reached;
			expect(await connectionRows.findOneByOrFail({id: connectionId})).toMatchObject({
				status: 'AUTHORIZED',
				syncStatus: 'QUEUED',
			});
			expect(added).not.toHaveBeenCalled();
			expect(await syncRuns.countBy({bankConnection: {id: connectionId}})).toBe(0);
		} finally {
			release.release();
			await authorized;
			queue.off('waiting', added);
		}

		expect(added).toHaveBeenCalledTimes(1);
		await finishedSyncs(connectionId);
	});
});
