import type {BankTransaction} from '@wisp/contracts';

import type {CorrectionPhase, UndoState} from '@/features/banking/api/use-category-correction';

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

export function correctionFailure(phase: CorrectionPhase) {
  if (phase === 'failed') return "Couldn't save the change. Nothing was changed.";
  if (phase === 'unreachable') return "Can't reach Wisp to check whether the change was saved.";
  return null;
}

export const canUndo = (undo: UndoState) =>
  undo.kind === 'ready' || undo.kind === 'undoing' || undo.kind === 'failed';

const updated = (changed: number) =>
  `${changed} ${changed === 1 ? 'transaction' : 'transactions'} updated`;

export function correctionAnnouncement(undo: UndoState) {
  if (undo.kind === 'ready') return updated(undo.ids.length);
  if (undo.kind === 'done' && undo.skipped === 0) return 'Change undone';
  return null;
}

export function correctionFlash(undo: UndoState) {
  if (undo.kind === 'ready')
    return undo.ids.length === 1 ? 'Updated' : `${undo.ids.length} updated`;
  if (undo.kind === 'done' && undo.skipped === 0) return 'Undone';
  return null;
}

export function undoMessage(undo: UndoState) {
  if (undo.kind === 'failed') return "Couldn't undo the change.";
  if (undo.kind === 'gone') return "This change can't be undone any more.";
  if (undo.kind !== 'done' || undo.skipped === 0) return null;
  return `Change undone. ${undo.skipped} ${undo.skipped === 1 ? 'transaction was' : 'transactions were'} left alone because ${undo.skipped === 1 ? 'it' : 'they'} changed since.`;
}
