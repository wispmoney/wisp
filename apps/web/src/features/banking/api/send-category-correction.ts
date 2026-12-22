import type {
  BankTransaction,
  BankTransactionCategoryUpdate,
  BankTransactionCategoryUpdateResult,
  BankTransactionSaveReference,
  BankTransactionUndoReference,
} from '@wisp/contracts';

import {type CorrectionAttempt, type SendOptions, sendCorrection} from './use-correction-attempt';

export type CategoryCorrection = Required<
  Omit<BankTransactionCategoryUpdate, keyof BankTransactionSaveReference>
>;

export type SavedCategory = {
  transaction: BankTransaction;
  updated: number;
} & BankTransactionUndoReference;

export const correctedIds = (
  id: BankTransaction['id'],
  {applyToTransactionIds}: CategoryCorrection,
) => [id, ...applyToTransactionIds];

export async function sendCategoryCorrection(
  id: BankTransaction['id'],
  {category, applyToTransactionIds, saveId}: CorrectionAttempt<CategoryCorrection>,
  options?: SendOptions,
): Promise<SavedCategory> {
  const {updated, undoId, undoableUntil, ...transaction} = await sendCorrection<
    BankTransactionCategoryUpdateResult,
    BankTransactionCategoryUpdate
  >(
    `/bank-transactions/${id}/category`,
    {category, applyToTransactionIds, saveId} satisfies BankTransactionCategoryUpdate,
    options,
  );
  return {transaction, updated, undoId, undoableUntil};
}
