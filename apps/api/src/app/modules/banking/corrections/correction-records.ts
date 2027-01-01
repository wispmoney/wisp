import {
	BANK_TRANSACTION_UNDO_WINDOW_MS,
	type BankTransactionCategory,
	type BankTransactionFollowUpsLeft,
	type BankTransactionUndoReference,
} from '@wisp/contracts';
import {type EntityManager, IsNull} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '../categorization/bank-transaction-categorization-input';
import {type StoredCategoryFields, storedCategoryFields} from '../categorization/category-fields';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {CorrectionUndoRow} from './correction-undo-row.entity';
import {CorrectionUndo} from './correction-undo.entity';

export type Correction =
	{kind: 'CATEGORY'} | {kind: 'TAG'; tagId: string} | {kind: 'LEFT_OUT_OF_TOTALS'; leftOutOfTotals: boolean};

export const REFERENCE_KEPT_MS = 24 * 60 * 60 * 1000;

function undoWindowEnd(createdAt: Date): Date {
	return new Date(createdAt.getTime() + BANK_TRANSACTION_UNDO_WINDOW_MS);
}

export function undoWindowEnded(createdAt: Date, now: Date): boolean {
	return undoWindowEnd(createdAt) <= now;
}

export function canBeUndone({restored, replacedAt, createdAt}: CorrectionUndo, now: Date): boolean {
	return restored === null && replacedAt === null && !undoWindowEnded(createdAt, now);
}

export type CorrectionSave = {id: string; hash: string};

export type SavedCorrection = {updated: number} & BankTransactionFollowUpsLeft & BankTransactionUndoReference;

export const followUpsLeft = (leftAsIs: number): BankTransactionFollowUpsLeft => (leftAsIs > 0 ? {leftAsIs} : {});

export function undoReference({id, createdAt}: Pick<CorrectionUndo, 'id' | 'createdAt'>) {
	return {undoId: id, undoableUntil: undoWindowEnd(createdAt).toISOString()};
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
	await rawQuery(manager, `SELECT 1 FROM "accounts" WHERE "id" = $1 FOR NO KEY UPDATE`, [ownerId]);
}

export async function lockOwnedTransactions(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds: readonly string[],
): Promise<BankTransaction[]> {
	if (transactionIds.length === 0) return [];
	return createOwnerScopedQuery(manager.getRepository(BankTransaction), ownerId)
		.addSelect(['bankAccount', 'connection'])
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
	{
		changesFollow = false,
		leftAsIs = 0,
		save,
	}: {changesFollow?: boolean; leftAsIs?: number; save?: CorrectionSave} = {},
): Promise<SavedCorrection> {
	const saved = {saveId: save?.id, saveHash: save?.hash, leftAsIs};
	if (rows.length === 0 && !changesFollow) {
		if (save) await manager.getRepository(CorrectionUndo).insert({accountId: ownerId, restored: 0, ...saved});
		return {updated: 0, ...followUpsLeft(leftAsIs)};
	}
	await deleteRecordedRows(manager, ownerId);
	await manager
		.getRepository(CorrectionUndo)
		.update({accountId: ownerId, replacedAt: IsNull()}, {replacedAt: () => 'now()', correction: null});
	const {generatedMaps} = await manager
		.getRepository(CorrectionUndo)
		.insert({accountId: ownerId, correction, ...saved});
	const [recorded] = generatedMaps as Array<Pick<CorrectionUndo, 'id' | 'createdAt'>>;
	const updated = await addCorrectedRows(manager, ownerId, recorded.id, rows);
	return {updated, ...followUpsLeft(leftAsIs), ...undoReference(recorded)};
}

export async function addCorrectedRows(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
	rows: ReadonlyArray<CorrectedRow | CorrectedCategoryRow>,
): Promise<number> {
	if (rows.length === 0) return 0;
	const {rows: added} = await rawQuery(
		manager,
		`INSERT INTO "correction_undo_rows" ("undoId", "transactionId", "role", "category", "inputHash", "before")
		SELECT undo."id", changed."transactionId", changed."role", changed."category", changed."inputHash", changed."before"
		FROM "correction_undos" undo, jsonb_to_recordset($3::jsonb)
			AS changed("transactionId" uuid, "role" varchar, "category" varchar, "inputHash" varchar, "before" jsonb)
		WHERE undo."id" = $2 AND undo."accountId" = $1
		ON CONFLICT DO NOTHING
		RETURNING "transactionId"`,
		[ownerId, undoId, JSON.stringify(rows)],
	);
	await manager
		.createQueryBuilder()
		.update(CorrectionUndo)
		.set({changed: () => '"changed" + :added'})
		.where({id: undoId, accountId: ownerId})
		.setParameters({added: added.length})
		.execute();
	return added.length;
}

export async function recordFollowUpsLeft(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
	leftAsIs: number,
): Promise<void> {
	await manager.getRepository(CorrectionUndo).update({id: undoId, accountId: ownerId}, {leftAsIs});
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
	return manager
		.getRepository(CorrectionUndoRow)
		.createQueryBuilder('recorded')
		.innerJoin('recorded.undo', 'undo')
		.innerJoin('recorded.transaction', 'transaction')
		.where('undo.accountId = :ownerId', {ownerId})
		.andWhere('undo.createdAt > :since', {since: new Date(now.getTime() - BANK_TRANSACTION_UNDO_WINDOW_MS)})
		.andWhere('recorded.role IS NOT NULL')
		.andWhere('transaction.merchantKey = :merchantKey', {merchantKey})
		.andWhere(ownedBankAccountSql(':ownerId', '"transaction"."bankAccountId"'))
		.getExists();
}

export async function leaveEditedRowsOutOfUndo(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds: readonly string[],
): Promise<void> {
	if (transactionIds.length === 0) return;
	await deleteRecordedRows(manager, ownerId, transactionIds);
}

async function deleteRecordedRows(
	manager: EntityManager,
	ownerId: Account['id'],
	transactionIds?: readonly string[],
): Promise<void> {
	const query = manager
		.createQueryBuilder()
		.delete()
		.from(CorrectionUndoRow)
		.where(
			'"undoId" IN (SELECT correction_undo."id" FROM "correction_undos" correction_undo WHERE correction_undo."accountId" = :ownerId)',
			{
				ownerId,
			},
		);
	if (transactionIds) query.andWhere('"transactionId" = ANY(:transactionIds::uuid[])', {transactionIds});
	await query.execute();
}
