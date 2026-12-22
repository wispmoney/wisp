import {jest} from '@jest/globals';
import Redis from 'ioredis';

import {REDIS} from '@core/redis/redis.constants';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankingConnectionLockService} from '@modules/banking/sync/banking-connection-lock.service';

import {getApp} from '../setup/e2e.setup';

const leaseKey = (connectionId: BankConnection['id']) => `banking:sync:${connectionId}`;

export async function holdSyncLease(connectionId: BankConnection['id']): Promise<() => Promise<void>> {
	const lease = await getApp().get(BankingConnectionLockService).acquire(connectionId);
	return async () => {
		lease.stop();
		await lease.release();
	};
}

export async function syncLeaseHeld(connectionId: BankConnection['id']): Promise<boolean> {
	return (await getApp().get<Redis>(REDIS).exists(leaseKey(connectionId))) === 1;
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
