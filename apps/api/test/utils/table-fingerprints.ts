import type {DataSource, QueryRunner} from 'typeorm';

/**
 * Reads each table's columns other than `excludedColumns` now, and returns a reader of every table's row count and
 * hash over those columns. Call it before a migration, so both fingerprints cover the columns that existed then.
 */
export async function tableFingerprinter(
	database: DataSource | QueryRunner,
	tables: readonly string[],
	excludedColumns: readonly string[],
): Promise<() => Promise<Record<string, unknown>>> {
	const columnsByTable = new Map<string, string[]>();
	for (const table of tables) {
		const columns = (await database.query(
			`SELECT column_name FROM information_schema.columns
			WHERE table_name = $1 AND NOT (column_name = ANY($2::text[])) ORDER BY column_name`,
			[table, excludedColumns],
		)) as Array<{column_name: string}>;
		columnsByTable.set(
			table,
			columns.map(({column_name}) => `"${column_name}"`),
		);
	}
	return async () => {
		const result: Record<string, unknown> = {};
		for (const [table, columns] of columnsByTable)
			result[table] = await database.query(
				`SELECT count(*)::int AS "rows", md5(coalesce(string_agg(row_text, '|' ORDER BY row_text), '')) AS "hash"
				FROM (SELECT ROW(${columns.join(', ')})::text AS row_text FROM "${table}") rows`,
			);
		return result;
	};
}
