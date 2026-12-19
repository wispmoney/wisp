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

export async function restoreRows(
	manager: EntityManager,
	{
		table,
		rowsAsEarlier,
		where = 'TRUE',
		values = {},
		onConflict,
		params,
	}: {
		table: string;
		rowsAsEarlier: string;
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
		SELECT ${columns.map((column) => values[column] ?? `earlier."${column}"`).join(', ')} FROM ${rowsAsEarlier} WHERE ${where}
		ON CONFLICT ${onConflict === 'replace' ? `("id") DO UPDATE SET ${update}` : 'DO NOTHING'}`,
		params,
	);
}

export function whileTransactionExistsSql(column: string, alsoIds?: string): string {
	const also = alsoIds ? ` OR ${column} IN (${alsoIds})` : '';
	return `CASE WHEN ${column} IN (SELECT "id" FROM "bank_transactions")${also} THEN ${column} END`;
}
