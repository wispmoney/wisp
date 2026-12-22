import type {QueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategoryUpdate,
  BankTransactionCategoryUpdateResult,
  BankTransactionSaveReference,
  BankTransactionUndoReference,
} from '@wisp/contracts';

import {sendCorrection} from './transaction-writes';

export type CategoryCorrection = Omit<
  BankTransactionCategoryUpdate,
  keyof BankTransactionSaveReference
>;

export type SavedCategory = {
  transaction: BankTransaction;
  updated: number;
} & BankTransactionUndoReference;

export const correctedIds = (
  id: BankTransaction['id'],
  {applyToTransactionIds = []}: CategoryCorrection,
) => [id, ...applyToTransactionIds];

export async function sendCategoryCorrection(
  queryClient: QueryClient,
  id: BankTransaction['id'],
  correction: CategoryCorrection,
  options?: {quiet: boolean; onLost: () => void},
): Promise<SavedCategory> {
  const {updated, undoId, undoableUntil, ...transaction} =
    await sendCorrection<BankTransactionCategoryUpdateResult>(queryClient, {
      path: `/bank-transactions/${id}/category`,
      ids: correctedIds(id, correction),
      body: correction,
      ...options,
    });
  return {transaction, updated, undoId, undoableUntil};
}
