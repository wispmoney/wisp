import {DataSource} from 'typeorm';

import {getApp} from '../setup/e2e.setup';
import {type Lock, waitForLocks} from './wait-utils';

export async function deadlockOnce<T>(
	{held, wanted}: {held: Lock; wanted: Lock},
	write: () => PromiseLike<T>,
): Promise<T> {
	const dataSource = getApp().get(DataSource);
	const opposing = dataSource.transaction(async (manager) => {
		const take = ([sql, ...key]: Lock) => manager.query(sql, key);
		await take(held);
		const writing = (async () => write())();
		writing.catch(() => undefined);
		await waitForLocks(dataSource, 1);
		await Promise.all([take(wanted), waitForLocks(dataSource, 2)]);
		return {writing};
	});
	return (await opposing).writing;
}
