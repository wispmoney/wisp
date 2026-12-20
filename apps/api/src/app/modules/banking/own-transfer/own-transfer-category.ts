import {sqlFinancialEvent} from '../bank-transaction-row-rules';
import {categoryResetSql, modelCategorizableSql, ruleCategorySql} from '../categorization/category-fields';
import {
	OWNER_ACCOUNTS_SQL,
	OwnTransferRecomputeResult,
	OwnTransferRecomputeScope,
	OwnTransferSqlExecutor,
	recomputeOwnTransfers,
	returnedIds,
} from './own-transfer-recompute';

const OWN_TRANSFER_CATEGORY_PROVIDER = 'own-transfer';
const OWN_TRANSFER_CATEGORY_RULE_VERSION = 'own-transfer-category-v1';

const TRANSFER_CATEGORY_SQL = `CASE upper("creditDebitIndicator") WHEN 'CRDT' THEN 'TRANSFER_IN' ELSE 'TRANSFER_OUT' END`;

async function applyOwnTransferCategories(
	executor: OwnTransferSqlExecutor,
	ownerId: string,
	transactionIds?: readonly string[],
): Promise<string[]> {
	if (transactionIds?.length === 0) return [];
	const ids = transactionIds ?? null;
	// apps/api/docs/derived-data-writes.md, "Writes": every guard sits on the target row, which PostgreSQL re-checks after a concurrent write.
	await executor.query(
		`UPDATE "bank_transactions"
		SET ${ruleCategorySql({category: TRANSFER_CATEGORY_SQL, provider: '$2', ruleVersion: '$3'})}
		WHERE "bankAccountId" IN (${OWNER_ACCOUNTS_SQL})
			AND ($4::uuid[] IS NULL OR "id" = ANY($4::uuid[]))
			AND "ownTransferEvidence" IS NOT NULL
			AND upper("creditDebitIndicator") IN ('CRDT', 'DBIT')
			AND "categorySource" IS DISTINCT FROM 'MANUAL'
			AND NOT ${sqlFinancialEvent()}
			AND (
				"category" IS DISTINCT FROM ${TRANSFER_CATEGORY_SQL}
				OR "categoryStatus" IS DISTINCT FROM 'COMPLETED'
				OR "categorySource" IS NOT NULL
				OR "categoryProvider" IS DISTINCT FROM $2
			)`,
		[ownerId, OWN_TRANSFER_CATEGORY_PROVIDER, OWN_TRANSFER_CATEGORY_RULE_VERSION, ids],
	);

	const requeued = await executor.query(
		`UPDATE "bank_transactions"
		SET ${categoryResetSql('PENDING')}
		WHERE "bankAccountId" IN (${OWNER_ACCOUNTS_SQL})
			AND ($3::uuid[] IS NULL OR "id" = ANY($3::uuid[]))
			AND "categoryProvider" = $2
			AND ${modelCategorizableSql()}
		RETURNING "id"`,
		[ownerId, OWN_TRANSFER_CATEGORY_PROVIDER, ids],
	);
	return returnedIds(requeued);
}

export async function recomputeOwnTransfersAndCategories(
	executor: OwnTransferSqlExecutor,
	ownerId: string,
	scope?: OwnTransferRecomputeScope,
): Promise<{result: OwnTransferRecomputeResult; requeuedIds: string[]}> {
	const result = await recomputeOwnTransfers(executor, ownerId, scope);
	const categoryIds = scope && [...new Set([...scope.transactionIds, ...result.changedIds])];
	return {result, requeuedIds: await applyOwnTransferCategories(executor, ownerId, categoryIds)};
}
