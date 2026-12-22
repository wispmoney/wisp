import {jest} from '@jest/globals';
import Redis from 'ioredis';

import {REDIS} from '@core/redis/redis.constants';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankingConnectionLockService} from '@modules/banking/sync/banking-connection-lock.service';

import {getApp} from '../setup/e2e.setup';

const LEASE_SECONDS = 15 * 60;
const RENEWAL_INTERVAL_MS = 5 * 60 * 1000;

const leaseKey = (connectionId: BankConnection['id']) => `banking:sync:${connectionId}`;

const heldLeases = new Set<() => Promise<void>>();

afterEach(async () => {
	for (const release of heldLeases) await release();
});

export async function holdSyncLease(connectionId: BankConnection['id']): Promise<() => Promise<void>> {
	const lease = await getApp().get(BankingConnectionLockService).acquire(connectionId);
	const release = async () => {
		if (!heldLeases.delete(release)) return;
		lease.stop();
		await lease.release();
	};
	heldLeases.add(release);
	return release;
}

export async function syncLeaseHeld(connectionId: BankConnection['id']): Promise<boolean> {
	return (await getApp().get<Redis>(REDIS).exists(leaseKey(connectionId))) === 1;
}

const ONLY_SET_INTERVAL: Parameters<typeof jest.useFakeTimers>[0] = {
	doNotFake: [
		'Date',
		'clearImmediate',
		'clearInterval',
		'clearTimeout',
		'hrtime',
		'nextTick',
		'performance',
		'queueMicrotask',
		'setImmediate',
		'setTimeout',
	],
};

export async function withSyncLeaseRenewals(
	connectionId: BankConnection['id'],
	work: (lease: {
		remainingSeconds: () => Promise<number>;
		expireIn: (seconds: number) => Promise<void>;
		owner: () => Promise<string | null>;
		giveTo: (owner: string) => Promise<void>;
		renew: () => void;
	}) => Promise<void>,
): Promise<void> {
	const redis = getApp().get<Redis>(REDIS);
	const key = leaseKey(connectionId);
	jest.useFakeTimers(ONLY_SET_INTERVAL);
	try {
		await work({
			remainingSeconds: () => redis.ttl(key),
			expireIn: async (seconds) => void (await redis.expire(key, seconds)),
			owner: () => redis.get(key),
			giveTo: async (owner) => void (await redis.set(key, owner, 'EX', LEASE_SECONDS)),
			renew: () => jest.advanceTimersByTime(RENEWAL_INTERVAL_MS),
		});
	} finally {
		jest.useRealTimers();
		await redis.del(key);
	}
}

export function onSyncLeaseRequest(connectionId: BankConnection['id'], work: () => Promise<void>): void {
	const redis = getApp().get<Redis>(REDIS);
	const set = redis.set.bind(redis) as (...args: unknown[]) => Promise<string | null>;
	let requested = false;
	jest.spyOn(redis, 'set').mockImplementation((async (...args: unknown[]) => {
		if (!requested && args[0] === leaseKey(connectionId)) {
			requested = true;
			await work();
		}
		return set(...args);
	}) as typeof redis.set);
}

export function syncLeaseRequested(connectionId: BankConnection['id']): Promise<void> {
	return new Promise((resolve) => onSyncLeaseRequest(connectionId, async () => resolve()));
}
