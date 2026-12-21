import type {EntityManager, UpdateQueryBuilder} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';

import {sqlFinancialEvent} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {categoryResetValues, modelCategorizableSql, ruleCategoryValues} from '../categorization/category-fields';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {OwnTransferRecomputeResult, OwnTransferRecomputeScope, recomputeOwnTransfers} from './own-transfer-recompute';

const OWN_TRANSFER_CATEGORY_PROVIDER = 'own-transfer';
const OWN_TRANSFER_CATEGORY_RULE_VERSION = 'own-transfer-category-v1';

const TRANSFER_CATEGORY_SQL = `CASE upper("creditDebitIndicator") WHEN 'CRDT' THEN 'TRANSFER_IN' ELSE 'TRANSFER_OUT' END`;

function ownedRows(
	query: UpdateQueryBuilder<BankTransaction>,
	ownerId: string,
	transactionIds: readonly string[] | undefined,
): UpdateQueryBuilder<BankTransaction> {
	query.where(ownedBankAccountSql(':ownerId'), {ownerId});
	if (transactionIds) query.andWhere('"id" = ANY(:transactionIds::uuid[])', {transactionIds});
	return query;
}

async function applyOwnTransferCategories(
	manager: EntityManager,
	ownerId: string,
	transactionIds?: readonly string[],
): Promise<string[]> {
	if (transactionIds?.length === 0) return [];
	const provider = OWN_TRANSFER_CATEGORY_PROVIDER;
	// apps/api/docs/derived-data-writes.md, "Writes": every guard sits on the target row, which PostgreSQL re-checks after a concurrent write.
	await ownedRows(
		manager
			.createQueryBuilder()
			.update(BankTransaction)
			.set({
				...KEEP_UPDATED_AT,
				...ruleCategoryValues({
					categorySql: TRANSFER_CATEGORY_SQL,
					provider,
					ruleVersion: OWN_TRANSFER_CATEGORY_RULE_VERSION,
				}),
			}),
		ownerId,
		transactionIds,
	)
		.andWhere('"ownTransferEvidence" IS NOT NULL')
		.andWhere(`upper("creditDebitIndicator") IN ('CRDT', 'DBIT')`)
		.andWhere(`"categorySource" IS DISTINCT FROM 'MANUAL'`)
		.andWhere(`NOT ${sqlFinancialEvent()}`)
		.andWhere(
			`("category" IS DISTINCT FROM ${TRANSFER_CATEGORY_SQL}
				OR "categoryStatus" IS DISTINCT FROM 'COMPLETED'
				OR "categorySource" IS NOT NULL
				OR "categoryProvider" IS DISTINCT FROM :provider)`,
			{provider},
		)
		.execute();

	const requeued = await ownedRows(
		manager
			.createQueryBuilder()
			.update(BankTransaction)
			.set({...KEEP_UPDATED_AT, ...categoryResetValues('PENDING')}),
		ownerId,
		transactionIds,
	)
		.andWhere('"categoryProvider" = :provider', {provider})
		.andWhere(modelCategorizableSql())
		.returning('"id"')
		.execute();
	return (requeued.raw as Array<Pick<BankTransaction, 'id'>>).map(({id}) => id);
}

export async function recomputeOwnTransfersAndCategories(
	manager: EntityManager,
	ownerId: string,
	scope?: OwnTransferRecomputeScope,
): Promise<{result: OwnTransferRecomputeResult; requeuedIds: string[]}> {
	const result = await recomputeOwnTransfers(manager, ownerId, scope);
	const categoryIds = scope && [...new Set([...scope.transactionIds, ...result.changedIds])];
	return {result, requeuedIds: await applyOwnTransferCategories(manager, ownerId, categoryIds)};
}
