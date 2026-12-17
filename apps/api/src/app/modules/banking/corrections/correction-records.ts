import type {BankTransactionCategory} from '@wisp/contracts';
import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '../categorization/bank-transaction-categorization-input';
import {type StoredCategoryFields, storedCategoryFields} from '../categorization/category-fields';
import {CorrectionUndo} from './correction-undo.entity';

export type Correction =
	| {kind: 'CATEGORY'; category: BankTransactionCategory}
	| {kind: 'TAG'; tagId: string}
	| {kind: 'LEFT_OUT_OF_TOTALS'; leftOutOfTotals: boolean};

/** `CHOICE` took the owner's category, `APPLIED` followed it, `RECHECKED` went back to the model. */
export type CorrectedRowRole = 'CHOICE' | 'APPLIED' | 'RECHECKED';

/** The category columns undo puts back, and the labels that must not have changed since. */
export type RowBeforeCategory = StoredCategoryFields &
	Pick<BankTransaction, 'ownTransferEvidence' | 'financialEventType'>;

export type CorrectedRow = {
	transactionId: string;
	role?: CorrectedRowRole;
	inputHash?: string;
	before?: RowBeforeCategory;
};

/**
 * Taken by every correction and undo before it touches a row, so an owner's corrections run one after another and one
 * of them is the newest. Account deletion locks the same row first; foreign keys to the account don't wait for it.
 */
export async function lockOwnerCorrections(manager: EntityManager, ownerId: Account['id']): Promise<void> {
	await manager.query(`SELECT 1 FROM "accounts" WHERE "id" = $1 FOR NO KEY UPDATE`, [ownerId]);
}

/** The owner's rows as they are now, locked until commit, so what is recorded is what the correction changed. */
export async function lockOwnedTransactions(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds: readonly string[],
): Promise<BankTransaction[]> {
	if (transactionIds.length === 0) return [];
	return (
		manager
			.getRepository(BankTransaction)
			.createQueryBuilder('transaction')
			// The bank's name is part of the categorization input.
			.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
			.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
			.where('connection."accountId" = :ownerId', {ownerId})
			.andWhere('transaction.id = ANY(:transactionIds)', {transactionIds})
			.orderBy('transaction.id')
			.setLock('pessimistic_write', undefined, ['transaction'])
			.getMany()
	);
}

/** `row` is the row before the correction wrote it. */
export function correctedCategoryRow(row: BankTransaction, role: CorrectedRowRole): CorrectedRow {
	return {
		transactionId: row.id,
		role,
		inputHash: createBankTransactionCategorizationInputHash(row),
		before: {
			...storedCategoryFields(row),
			ownTransferEvidence: row.ownTransferEvidence,
			financialEventType: row.financialEventType,
		},
	};
}

/**
 * Records a correction in the transaction that makes it, in place of the owner's earlier one, and returns its undo
 * reference. A correction that changed nothing is not recorded, so the earlier one can still be undone.
 */
export async function recordCorrection(
	manager: EntityManager,
	ownerId: Account['id'],
	correction: Correction,
	rows: readonly CorrectedRow[],
): Promise<CorrectionUndo['id'] | undefined> {
	if (rows.length === 0) return undefined;
	await manager.query(
		`DELETE FROM "correction_undo_rows" recorded USING "correction_undos" undo
		WHERE undo."id" = recorded."undoId" AND undo."accountId" = $1`,
		[ownerId],
	);
	await manager.query(
		`UPDATE "correction_undos" SET "replacedAt" = now() WHERE "accountId" = $1 AND "replacedAt" IS NULL`,
		[ownerId],
	);
	const [{id}] = await manager.query<Array<{id: string}>>(
		`INSERT INTO "correction_undos" ("accountId", "correction") VALUES ($1, $2) RETURNING "id"`,
		[ownerId, JSON.stringify(correction)],
	);
	await addCorrectedRows(manager, ownerId, id, rows);
	return id;
}

/** A row the correction already holds keeps the state recorded first. */
export async function addCorrectedRows(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
	rows: readonly CorrectedRow[],
): Promise<void> {
	const added = await manager.query<unknown[]>(
		`INSERT INTO "correction_undo_rows" ("undoId", "transactionId", "role", "inputHash", "before")
		SELECT undo."id", changed."transactionId", changed."role", changed."inputHash", changed."before"
		FROM "correction_undos" undo, jsonb_to_recordset($3::jsonb)
			AS changed("transactionId" uuid, "role" varchar, "inputHash" varchar, "before" jsonb)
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
