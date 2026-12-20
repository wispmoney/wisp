import type {BankTransactionCategory} from '@wisp/contracts';
import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '../categorization/bank-transaction-categorization-input';
import {type StoredCategoryFields, storedCategoryFields} from '../categorization/category-fields';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {CorrectionUndo} from './correction-undo.entity';

export type Correction =
	{kind: 'CATEGORY'} | {kind: 'TAG'; tagId: string} | {kind: 'LEFT_OUT_OF_TOTALS'; leftOutOfTotals: boolean};

export const UNDO_WINDOW_MS = 60 * 60 * 1000;

export const REFERENCE_KEPT_MS = 24 * 60 * 60 * 1000;

export function undoWindowEnded(createdAt: Date, now: Date): boolean {
	return createdAt.getTime() + UNDO_WINDOW_MS <= now.getTime();
}

export function canBeUndone({restored, replacedAt, createdAt}: CorrectionUndo, now: Date): boolean {
	return restored === null && replacedAt === null && !undoWindowEnded(createdAt, now);
}

export type CorrectedRowRole = 'CHOICE' | 'APPLIED' | 'RECHECKED';

export type RowBeforeCategory = StoredCategoryFields &
	Pick<BankTransaction, 'ownTransferEvidence' | 'financialEventType'>;

type CorrectedRow = {transactionId: string};

export type CorrectedCategoryRow = CorrectedRow & {
	role: CorrectedRowRole;
	category: BankTransactionCategory | null;
	inputHash: string;
	before: RowBeforeCategory;
};

export async function lockOwnerCorrections(manager: EntityManager, ownerId: Account['id']): Promise<void> {
	await manager.query(`SELECT 1 FROM "accounts" WHERE "id" = $1 FOR NO KEY UPDATE`, [ownerId]);
}

export async function lockOwnedTransactions(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds: readonly string[],
): Promise<BankTransaction[]> {
	if (transactionIds.length === 0) return [];
	return manager
		.getRepository(BankTransaction)
		.createQueryBuilder('transaction')
		.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
		.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
		.where('connection."accountId" = :ownerId', {ownerId})
		.andWhere('transaction.id = ANY(:transactionIds)', {transactionIds})
		.orderBy('transaction.id')
		.setLock('pessimistic_write', undefined, ['transaction'])
		.getMany();
}

export function correctedCategoryRow(
	row: BankTransaction,
	given: Pick<CorrectedCategoryRow, 'role' | 'category'>,
): CorrectedCategoryRow {
	return {
		transactionId: row.id,
		...given,
		inputHash: createBankTransactionCategorizationInputHash(row),
		before: {
			...storedCategoryFields(row),
			ownTransferEvidence: row.ownTransferEvidence,
			financialEventType: row.financialEventType,
		},
	};
}

export async function recordCorrection(
	manager: EntityManager,
	ownerId: Account['id'],
	correction: Correction,
	rows: ReadonlyArray<CorrectedRow | CorrectedCategoryRow>,
	{changesFollow = false}: {changesFollow?: boolean} = {},
): Promise<CorrectionUndo['id'] | undefined> {
	if (rows.length === 0 && !changesFollow) return undefined;
	await manager.query(
		`DELETE FROM "correction_undo_rows" recorded USING "correction_undos" undo
		WHERE undo."id" = recorded."undoId" AND undo."accountId" = $1`,
		[ownerId],
	);
	await manager.query(
		`UPDATE "correction_undos" SET "replacedAt" = now(), "correction" = NULL
		WHERE "accountId" = $1 AND "replacedAt" IS NULL`,
		[ownerId],
	);
	const [{id}] = await manager.query<Array<{id: string}>>(
		`INSERT INTO "correction_undos" ("accountId", "correction") VALUES ($1, $2) RETURNING "id"`,
		[ownerId, JSON.stringify(correction)],
	);
	await addCorrectedRows(manager, ownerId, id, rows);
	return id;
}

export async function addCorrectedRows(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
	rows: ReadonlyArray<CorrectedRow | CorrectedCategoryRow>,
): Promise<void> {
	if (rows.length === 0) return;
	const added = await manager.query<unknown[]>(
		`INSERT INTO "correction_undo_rows" ("undoId", "transactionId", "role", "category", "inputHash", "before")
		SELECT undo."id", changed."transactionId", changed."role", changed."category", changed."inputHash", changed."before"
		FROM "correction_undos" undo, jsonb_to_recordset($3::jsonb)
			AS changed("transactionId" uuid, "role" varchar, "category" varchar, "inputHash" varchar, "before" jsonb)
		WHERE undo."id" = $2 AND undo."accountId" = $1
		ON CONFLICT DO NOTHING
		RETURNING "transactionId"`,
		[ownerId, undoId, JSON.stringify(rows)],
	);
	await manager.query(
		`UPDATE "correction_undos" SET "changed" = "changed" + $3 WHERE "id" = $2 AND "accountId" = $1`,
		[ownerId, undoId, added.length],
	);
}

export async function findCorrection(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
): Promise<CorrectionUndo | null> {
	return manager.getRepository(CorrectionUndo).findOneBy({id: undoId, accountId: ownerId});
}

export async function isMerchantCorrectionOpen(
	manager: EntityManager,
	ownerId: Account['id'],
	merchantKey: string,
	now: Date,
): Promise<boolean> {
	const rows = await manager.query<unknown[]>(
		`SELECT 1 FROM "correction_undo_rows" recorded
		JOIN "correction_undos" undo ON undo."id" = recorded."undoId"
		JOIN "bank_transactions" transaction ON transaction."id" = recorded."transactionId"
		WHERE undo."accountId" = $1 AND undo."createdAt" > $3 AND recorded."role" IS NOT NULL
			AND transaction."merchantKey" = $2 AND ${ownedBankAccountSql('$1', 'transaction."bankAccountId"')}
		LIMIT 1`,
		[ownerId, merchantKey, new Date(now.getTime() - UNDO_WINDOW_MS)],
	);
	return rows.length > 0;
}

export async function leaveEditedRowsOutOfUndo(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds: readonly string[],
): Promise<void> {
	if (transactionIds.length === 0) return;
	await manager.query(
		`DELETE FROM "correction_undo_rows" recorded USING "correction_undos" undo
		WHERE undo."id" = recorded."undoId" AND undo."accountId" = $1 AND recorded."transactionId" = ANY($2::uuid[])`,
		[ownerId, [...transactionIds]],
	);
}
