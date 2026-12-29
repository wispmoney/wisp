import {DataSource} from 'typeorm';

export async function waitFor<T>(
	read: () => Promise<T>,
	predicate: (value: T) => boolean,
	timeoutMs = 10_000,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let value = await read();
	while (!predicate(value) && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		value = await read();
	}
	if (!predicate(value))
		throw new Error(`Timed out after ${timeoutMs}ms waiting for the expected response: ${JSON.stringify(value)}`);
	return value;
}

export async function lockWaits(dataSource: DataSource): Promise<number> {
	const [{waiting}] = await dataSource.query<Array<{waiting: number}>>(
		`SELECT count(*)::int AS "waiting" FROM pg_stat_activity
		WHERE datname = current_database() AND wait_event_type = 'Lock'`,
	);
	return waiting;
}

export function waitForLocks(dataSource: DataSource, count: number): Promise<number> {
	return waitFor(
		() => lockWaits(dataSource),
		(waiting) => waiting === count,
	);
}

export type Lock = readonly [sql: string, key?: string];

export const rowLock = (table: string, id: string): Lock => [
	`SELECT 1 FROM "${table}" WHERE "id" = $1 FOR NO KEY UPDATE`,
	id,
];

export async function holdRow(dataSource: DataSource, table: string, id: string): Promise<() => Promise<void>> {
	const runner = dataSource.createQueryRunner();
	await runner.startTransaction();
	const [sql, key] = rowLock(table, id);
	await runner.query(sql, [key]);
	return async () => {
		if (runner.isReleased) return;
		await runner.commitTransaction();
		await runner.release();
	};
}
