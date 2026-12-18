import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';

/**
 * Hides keep following their payments when rows of the account are removed: each removed row's id is replaced by the
 * row standing in for it, or dropped when none does. Runs in the caller's transaction, locking the hides it changes.
 */
export async function replaceHiddenSeriesPayments(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	replacement: ReadonlyMap<string, string | null>,
): Promise<void> {
	if (replacement.size === 0) return;
	const hides: Array<{id: string; transactionIds: string[]}> = await manager.query(
		`SELECT hide."id", hide."transactionIds" FROM "recurring_series_hides" hide
		INNER JOIN "bank_connections" connection ON connection."accountId" = hide."accountId"
		INNER JOIN "bank_accounts" bank_account ON bank_account."bankConnectionId" = connection."id"
		WHERE bank_account."id" = $1 AND hide."accountId" = $3 AND hide."transactionIds" && $2::uuid[]
		FOR UPDATE OF hide`,
		[bankAccountId, [...replacement.keys()], ownerId],
	);
	for (const hide of hides) {
		const transactionIds = [
			...new Set(hide.transactionIds.flatMap((id) => (replacement.has(id) ? (replacement.get(id) ?? []) : [id]))),
		];
		await manager.query(
			`UPDATE "recurring_series_hides" SET "transactionIds" = $2::uuid[], "updatedAt" = now()
			WHERE "id" = $1 AND "accountId" = $3`,
			[hide.id, transactionIds, ownerId],
		);
	}
}

/** The owner's hides as they are now, each as its JSON. */
export async function copySeriesHides(manager: EntityManager, ownerId: Account['id']): Promise<unknown[]> {
	const [{hides}] = await manager.query<Array<{hides: unknown[]}>>(
		`SELECT COALESCE(jsonb_agg(to_jsonb(hide) ORDER BY hide."id"), '[]'::jsonb) AS "hides"
		FROM "recurring_series_hides" hide WHERE hide."accountId" = $1`,
		[ownerId],
	);
	return hides;
}

/** Of a copy of the owner's hides, the ones that differ now. */
export async function changedSeriesHides(
	manager: EntityManager,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<unknown[]> {
	const [{hides}] = await manager.query<Array<{hides: unknown[]}>>(
		`SELECT COALESCE(jsonb_agg(earlier), '[]'::jsonb) AS "hides" FROM jsonb_array_elements($1::jsonb) earlier
		WHERE NOT EXISTS (
			SELECT 1 FROM "recurring_series_hides" hide
			WHERE hide."id" = (earlier->>'id')::uuid AND hide."accountId" = $2 AND to_jsonb(hide) = earlier
		)`,
		[JSON.stringify(copy), ownerId],
	);
	return hides;
}

/** Puts the payments of copied hides that are still there back as they were. */
export async function restoreSeriesHides(
	manager: EntityManager,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<void> {
	await manager.query(
		`UPDATE "recurring_series_hides" hide
		SET "transactionIds" = earlier."transactionIds", "updatedAt" = earlier."updatedAt"
		FROM jsonb_populate_recordset(NULL::"recurring_series_hides", $1::jsonb) earlier
		WHERE hide."id" = earlier."id" AND hide."accountId" = $2`,
		[JSON.stringify(copy), ownerId],
	);
}
