import {
  BANK_TRANSACTION_UNDO_ERROR_CODES,
  BANK_TRANSACTION_UNDO_WINDOW_MS,
  type BankTransactionUndoReference,
} from '@wisp/contracts';

import {HttpError, errorCode} from '@/utils/api';

import {mayHaveArrived} from './transaction-writes';

export type UndoReference = {undoId: string; updated: number; deadline: number};

export function undoDeadline(undoableUntil: string) {
  const now = Date.now();
  const left = Date.parse(undoableUntil) - now;
  const deviceClockIsRight = left > 0 && left <= BANK_TRANSACTION_UNDO_WINDOW_MS;
  return now + (deviceClockIsRight ? left : BANK_TRANSACTION_UNDO_WINDOW_MS);
}

export function undoReference(
  {undoId, undoableUntil}: BankTransactionUndoReference,
  updated: number,
): UndoReference | null {
  if (!undoId || !undoableUntil) return null;
  return {undoId, updated, deadline: undoDeadline(undoableUntil)};
}

export const replacesUndo = ({updated, undoId}: {updated: number} & BankTransactionUndoReference) =>
  updated > 0 || undoId !== undefined;

export function undoFailure(error: unknown): 'gone' | 'unknown' | 'failed' {
  if (
    errorCode(error, BANK_TRANSACTION_UNDO_ERROR_CODES) ||
    (error instanceof HttpError && error.status === 404)
  )
    return 'gone';
  return mayHaveArrived(error) ? 'unknown' : 'failed';
}
