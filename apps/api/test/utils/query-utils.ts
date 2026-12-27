import {jest} from '@jest/globals';
import {DataSource, type QueryResult} from 'typeorm';

import {getApp} from '../setup/e2e.setup';

type AroundQuery = {
	parameter?: string;
	before?: () => Promise<void>;
	after?: (rows: unknown[]) => Promise<void>;
};

export function queriesWith(sqlPart: string): string[] {
	const dataSource = getApp().get(DataSource);
	const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
	const sent: string[] = [];
	jest.spyOn(dataSource, 'createQueryRunner').mockImplementation((mode) => {
		const runner = createQueryRunner(mode);
		const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown>;
		jest.spyOn(runner, 'query').mockImplementation((...args: unknown[]) => {
			if (String(args[0]).includes(sqlPart)) sent.push(String(args[0]));
			return query(...args);
		});
		return runner;
	});
	return sent;
}

export function aroundQuery(sqlPart: string, {parameter = '', before, after}: AroundQuery): void {
	const dataSource = getApp().get(DataSource);
	const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
	let reached = false;
	jest.spyOn(dataSource, 'createQueryRunner').mockImplementation((mode) => {
		const runner = createQueryRunner(mode);
		const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown>;
		jest.spyOn(runner, 'query').mockImplementation(async (...args: unknown[]) => {
			const matches = String(args[0]).includes(sqlPart) && JSON.stringify(args[1] ?? []).includes(parameter);
			if (reached || !matches) return query(...args);
			reached = true;
			await before?.();
			const result = await query(...args);
			await after?.(Array.isArray(result) ? result : (result as QueryResult<unknown>).records);
			return result;
		});
		return runner;
	});
}
