import type {EntityManager} from 'typeorm';

async function insertableColumns(manager: EntityManager, table: string): Promise<string[]> {
	const columns = await manager.query<Array<{name: string}>>(
		`SELECT column_name AS "name" FROM information_schema.columns
		WHERE table_schema = current_schema() AND table_name = $1 AND is_generated = 'NEVER'
		ORDER BY ordinal_position`,
		[table],
	);
	return columns.map(({name}) => name);
}

/**
 * Writes rows copied as JSON back into `table`: `INSERT INTO table SELECT … FROM from WHERE where`, where `from` names
 * the copy `earlier`, with `values` in place of a column's earlier value where given. On a row with the same id, every
 * column takes the earlier value (`replace`) or the row stays as it is (`keep`).
 */
export async function restoreRows(
	manager: EntityManager,
	{
		table,
		from,
		where = 'TRUE',
		values = {},
		onConflict,
		params,
	}: {
		table: string;
		from: string;
		where?: string;
		values?: Record<string, string>;
		onConflict: 'replace' | 'keep';
		params: unknown[];
	},
): Promise<void> {
	const columns = await insertableColumns(manager, table);
	const quoted = columns.map((column) => `"${column}"`);
	const update = quoted.map((column) => `${column} = EXCLUDED.${column}`).join(', ');
	await manager.query(
		`INSERT INTO "${table}" (${quoted.join(', ')})
		SELECT ${columns.map((column) => values[column] ?? `earlier."${column}"`).join(', ')} FROM ${from} WHERE ${where}
		ON CONFLICT ${onConflict === 'replace' ? `("id") DO UPDATE SET ${update}` : 'DO NOTHING'}`,
		params,
	);
}

/** The id in `column` while that transaction exists, else null, as the reference's `SET NULL` foreign key leaves it. */
export function whileTransactionExistsSql(column: string): string {
	return `CASE WHEN ${column} IN (SELECT "id" FROM "bank_transactions") THEN ${column} END`;
}
