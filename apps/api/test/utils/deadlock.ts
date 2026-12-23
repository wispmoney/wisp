import {DataSource} from 'typeorm';

import {getApp} from '../setup/e2e.setup';
import {waitForLocks} from './wait-utils';

type Lock = readonly [sql: string, key: string];

export const rowLock = (table: string, id: string): Lock => [
	`SELECT 1 FROM "${table}" WHERE "id" = $1 FOR NO KEY UPDATE`,
	id,
];

export async function deadlockOnce<T>(
	{held, wanted}: {held: Lock; wanted: Lock},
	write: () => PromiseLike<T>,
): Promise<T> {
	const dataSource = getApp().get(DataSource);
	const opposing = dataSource.transaction(async (manager) => {
		const take = ([sql, key]: Lock) => manager.query(sql, [key]);
		await take(held);
		const writing = (async () => write())();
		writing.catch(() => undefined);
		await waitForLocks(dataSource, 1);
		await Promise.all([take(wanted), waitForLocks(dataSource, 2)]);
		return {writing};
	});
	return (await opposing).writing;
}
