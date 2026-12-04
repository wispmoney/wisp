import type {DataSource, QueryRunner} from 'typeorm';

/**
 * Row count and hash of each table over its columns other than `excludedColumns`, so a migration spec can show the
 * tables it must not change stayed the same, without a column the migration adds reading as a change.
 */
export async function tableFingerprints(
	database: DataSource | QueryRunner,
	tables: readonly string[],
	excludedColumns: readonly string[],
): Promise<Record<string, unknown>> {
	const result: Record<string, unknown> = {};
	for (const table of tables) {
		const columns = (
			(await database.query(
				`SELECT column_name FROM information_schema.columns
				WHERE table_name = $1 AND NOT (column_name = ANY($2::text[])) ORDER BY column_name`,
				[table, excludedColumns],
			)) as Array<{column_name: string}>
		).map(({column_name}) => `"${column_name}"`);
		result[table] = await database.query(
			`SELECT count(*)::int AS "rows", md5(coalesce(string_agg(row_text, '|' ORDER BY row_text), '')) AS "hash"
			FROM (SELECT ROW(${columns.join(', ')})::text AS row_text FROM "${table}") rows`,
		);
	}
	return result;
}
