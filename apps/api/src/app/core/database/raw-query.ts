import type {EntityManager, QueryResult} from 'typeorm';

export type RawQueryResult<Row> = {rows: Row[]; affected: number};

export async function rawQuery<Row = never>(
	manager: EntityManager,
	sql: string,
	parameters: unknown[] = [],
): Promise<RawQueryResult<Row>> {
	const runner = manager.queryRunner ?? manager.dataSource.createQueryRunner();
	try {
		const result = (await runner.query(sql, parameters, true)) as QueryResult<Row>;
		return {rows: result.records, affected: result.affected ?? 0};
	} finally {
		if (runner !== manager.queryRunner) await runner.release();
	}
}
