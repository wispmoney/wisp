import {categoryResetSql, modelCategorizableSql, ruleCategorySql} from '../categorization/category-fields';
import {
	OwnTransferRecomputeResult,
	OwnTransferRecomputeScope,
	OwnTransferSqlExecutor,
	recomputeOwnTransfers,
} from './own-transfer-recompute';

export const OWN_TRANSFER_CATEGORY_PROVIDER = 'own-transfer';
export const OWN_TRANSFER_CATEGORY_RULE_VERSION = 'own-transfer-category-v1';

const TRANSFER_CATEGORY_SQL = `CASE upper("creditDebitIndicator") WHEN 'CRDT' THEN 'TRANSFER_IN' ELSE 'TRANSFER_OUT' END`;

const OWNER_ACCOUNTS_SQL = `SELECT account."id" FROM "bank_accounts" account
	JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"
	WHERE connection."accountId" = $1`;

/**
 * Manual categories and currency exchanges are never touched. The caller enqueues the returned ids after its
 * transaction commits.
 */
export async function applyOwnTransferCategories(
	executor: OwnTransferSqlExecutor,
	ownerId: string,
	transactionIds?: readonly string[],
): Promise<string[]> {
	if (transactionIds?.length === 0) return [];
	const ids = transactionIds ?? null;
	// A single-table UPDATE keeps every condition on the target row, so Postgres re-checks all of them when a
	// concurrent write (for example a manual category) commits first.
	await executor.query(
		`UPDATE "bank_transactions"
		SET ${ruleCategorySql({category: TRANSFER_CATEGORY_SQL, provider: '$2', ruleVersion: '$3'})}
		WHERE "bankAccountId" IN (${OWNER_ACCOUNTS_SQL})
			AND ($4::uuid[] IS NULL OR "id" = ANY($4::uuid[]))
			AND "ownTransferEvidence" IS NOT NULL
			AND upper("creditDebitIndicator") IN ('CRDT', 'DBIT')
			AND "categorySource" IS DISTINCT FROM 'MANUAL'
			AND "financialEventType" IS NULL
			AND (
				"category" IS DISTINCT FROM ${TRANSFER_CATEGORY_SQL}
				OR "categoryStatus" IS DISTINCT FROM 'COMPLETED'
				OR "categorySource" IS NOT NULL
				OR "categoryProvider" IS DISTINCT FROM $2
			)`,
		[ownerId, OWN_TRANSFER_CATEGORY_PROVIDER, OWN_TRANSFER_CATEGORY_RULE_VERSION, ids],
	);

	const requeued = (await executor.query(
		`UPDATE "bank_transactions"
		SET ${categoryResetSql('PENDING')}
		WHERE "bankAccountId" IN (${OWNER_ACCOUNTS_SQL})
			AND ($3::uuid[] IS NULL OR "id" = ANY($3::uuid[]))
			AND "categoryProvider" = $2
			AND ${modelCategorizableSql()}
		RETURNING "id"`,
		[ownerId, OWN_TRANSFER_CATEGORY_PROVIDER, ids],
	)) as [Array<{id: string}>, number] | Array<{id: string}>;
	const rows = Array.isArray(requeued[0]) ? (requeued[0] as Array<{id: string}>) : (requeued as Array<{id: string}>);
	return rows.map(({id}) => id);
}

/** The caller enqueues the returned rows after its transaction commits. */
export async function recomputeOwnTransfersAndCategories(
	executor: OwnTransferSqlExecutor,
	ownerId: string,
	scope?: OwnTransferRecomputeScope,
): Promise<{result: OwnTransferRecomputeResult; requeuedIds: string[]}> {
	const result = await recomputeOwnTransfers(executor, ownerId, scope);
	const categoryIds = scope && [...new Set([...scope.transactionIds, ...result.changedIds])];
	return {result, requeuedIds: await applyOwnTransferCategories(executor, ownerId, categoryIds)};
}
