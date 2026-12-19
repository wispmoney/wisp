import type {BankTransaction} from '@wisp/contracts';

import type {UndoState} from '@/features/banking/api/use-category-correction';

export const isMovement = (transaction: BankTransaction) =>
  transaction.financialEventType === 'CURRENCY_EXCHANGE' || Boolean(transaction.ownTransfer);

export function inTotalsLabel(transaction: BankTransaction) {
  if (transaction.bankAccountHidden) return 'Hidden account';
  if (transaction.leftOutOfTotals) return 'Left out';
  if (transaction.financialEventType === 'CURRENCY_EXCHANGE') return 'Currency exchange';
  if (transaction.ownTransfer) return 'Own transfer';
  if (Number(transaction.amount) < 0) return 'Spending';
  return transaction.category === 'REFUND' ? 'Refund' : 'Income';
}

export const canUndo = (undo: UndoState) =>
  undo.kind === 'ready' || undo.kind === 'undoing' || undo.kind === 'failed';

export function undoMessage(undo: UndoState) {
  if (undo.kind === 'failed') return "Couldn't undo the change. Try again.";
  if (undo.kind === 'gone') return "This change can't be undone any more.";
  if (undo.kind !== 'done') return null;
  if (undo.skipped === 0) return 'Change undone';
  return `Change undone. ${undo.skipped} ${undo.skipped === 1 ? 'transaction was' : 'transactions were'} left alone because ${undo.skipped === 1 ? 'it' : 'they'} changed since.`;
}
