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
  leftAsIs: number;
} & BankTransactionUndoReference;

export const correctedIds = (id: BankTransaction['id'], {followUps}: CategoryCorrection) => [
  id,
  ...followUps.map(({transactionId}) => transactionId),
];

export async function sendCategoryCorrection(
  id: BankTransaction['id'],
  {category, followUps, saveId}: CorrectionAttempt<CategoryCorrection>,
  options?: SendOptions,
): Promise<SavedCategory> {
  const {
    updated,
    leftAsIs = 0,
    undoId,
    undoableUntil,
    ...transaction
  } = await sendCorrection<BankTransactionCategoryUpdateResult, BankTransactionCategoryUpdate>(
    `/bank-transactions/${id}/category`,
    {category, followUps, saveId} satisfies BankTransactionCategoryUpdate,
    options,
  );
  return {transaction, updated, leftAsIs, undoId, undoableUntil};
}
