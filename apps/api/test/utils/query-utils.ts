import {jest} from '@jest/globals';
import {DataSource, type QueryResult} from 'typeorm';

import {getApp} from '../setup/e2e.setup';

type AroundQuery = {before?: () => Promise<void>; after?: (rows: unknown[]) => Promise<void>};

/** Runs `before` or `after` around the first query whose SQL holds `sqlPart`, while the request that sent it waits. */
export function aroundQuery(sqlPart: string, {before, after}: AroundQuery): void {
	const dataSource = getApp().get(DataSource);
	const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
	let reached = false;
	jest.spyOn(dataSource, 'createQueryRunner').mockImplementation((mode) => {
		const runner = createQueryRunner(mode);
		const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown>;
		jest.spyOn(runner, 'query').mockImplementation(async (...args: unknown[]) => {
			if (reached || !String(args[0]).includes(sqlPart)) return query(...args);
			reached = true;
			await before?.();
			const result = await query(...args);
			await after?.(Array.isArray(result) ? result : (result as QueryResult<unknown>).records);
			return result;
		});
		return runner;
	});
}
