import type {BankTransaction} from '@wisp/contracts';

import type {
  CorrectionPhase,
  RefreshState,
  UndoState,
} from '@/features/banking/api/use-category-correction';
import {NO_CHANGES} from '@/features/banking/api/use-correction-attempt';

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

export const DRAFT_FAILURE = {
  note: "Couldn't save the note.",
  tags: "Couldn't save the tags.",
} as const;

export const MAKE_AGAIN = {note: 'Write it again.', tags: 'Choose them again.'} as const;

export function correctionFailure(phase: CorrectionPhase) {
  if (phase === 'failed') return "Couldn't save the change. Nothing was changed.";
  if (phase === 'unreachable') return "Can't reach Wisp to check whether the change was saved.";
  return null;
}

export const canUndo = (undo: UndoState) =>
  undo.kind === 'ready' ||
  undo.kind === 'undoing' ||
  undo.kind === 'failed' ||
  undo.kind === 'unknown';

const isSaved = (undo: UndoState) => undo.kind === 'ready' || undo.kind === 'unavailable';

const updated = (changed: number) =>
  changed === 0
    ? NO_CHANGES
    : `${changed} ${changed === 1 ? 'transaction' : 'transactions'} updated`;

export function correctionAnnouncement(undo: UndoState) {
  if (isSaved(undo)) return updated(undo.updated);
  if (undo.kind === 'done' && undo.skipped === 0) return 'Change undone';
  return null;
}

export function correctionFlash(undo: UndoState) {
  if (isSaved(undo)) {
    if (undo.updated === 0) return 'No change';
    return undo.updated > 1 && undo.updated < 100 ? `${undo.updated} updated` : 'Updated';
  }
  if (undo.kind === 'done' && undo.skipped === 0) return 'Undone';
  return null;
}

export function undoMessage(undo: UndoState) {
  if (undo.kind === 'failed') return "Couldn't undo the change.";
  if (undo.kind === 'unknown') return "Couldn't confirm the undo.";
  if (undo.kind === 'gone') return "This change can't be undone any more.";
  if (undo.kind !== 'done' || undo.skipped === 0) return null;
  return `Undone, except ${undo.skipped} ${undo.skipped === 1 ? 'transaction' : 'transactions'} that changed since.`;
}

export type DetailsMessage = {text: string; failed?: boolean; retriesRefresh?: boolean};

export function detailsMessage({
  undo,
  refresh,
  online,
  hint,
}: {
  undo: UndoState;
  refresh: RefreshState;
  online: boolean;
  hint: string | null;
}): DetailsMessage | null {
  if (!online && canUndo(undo)) return {text: 'Connect to the internet to undo.'};
  if (undo.kind === 'unknown')
    return {text: `${undoMessage(undo)} Press Undo again.`, failed: true};
  if (undo.kind === 'failed') return {text: undoMessage(undo)!, failed: true};
  if (refresh === 'failed' || refresh === 'retrying')
    return {text: "Saved. Couldn't refresh the rest.", retriesRefresh: true};
  const text = undoMessage(undo) ?? hint;
  return text === null ? null : {text};
}
