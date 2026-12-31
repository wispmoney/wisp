import type {BankTransaction} from '@wisp/contracts';
import {Landmark, type LucideIcon, Repeat} from 'lucide-react';

import type {FailureInPlace} from '@/components/core/gives-way';
import type {
  CorrectionPhase,
  RefreshState,
  UndoState,
} from '@/features/banking/api/use-category-correction';
import {NO_CHANGES} from '@/features/banking/api/use-correction-attempt';
import {
  formatBankTransactionCategorySource,
  formatBankTransactionDate,
  formatOwnTransferEvidence,
  formatWaitingTransaction,
  isUncategorized,
  unbrokenDate,
} from '@/features/banking/utils/formatters';
import {categoryOf} from '@/features/banking/utils/transaction-lines';
import {dotted} from '@/utils/dotted';
import {formatMoney} from '@/utils/money';

import {FACETS} from './facets';
import {similarLeftAsIs, transactionCount} from './lines';

export const isMovement = (transaction: BankTransaction) =>
  transaction.financialEventType === 'CURRENCY_EXCHANGE' || Boolean(transaction.ownTransfer);

export const movementLabel = ({financialEventType}: BankTransaction) =>
  financialEventType === 'CURRENCY_EXCHANGE' ? 'Currency exchange' : 'Own transfer';

export function categoryReason(transaction: BankTransaction) {
  const {categoryStatus, categorySource, categoryWaitingUntil} = transaction;
  if (categoryWaitingUntil) return formatWaitingTransaction(categoryWaitingUntil);
  if (categoryStatus === 'FAILED') return "Couldn't be categorized. Choose a category.";
  if (isUncategorized(transaction)) return null;
  return categorySource === 'MANUAL' ? null : formatBankTransactionCategorySource(categorySource);
}

export function categoryValue(transaction: BankTransaction) {
  if (transaction.categoryWaitingUntil)
    return `Waiting until ${unbrokenDate(transaction.categoryWaitingUntil)}`;
  const {label, kind} = categoryOf(transaction);
  return kind === 'uncategorized' ? 'Choose a category' : label;
}

export const canSetCategory = (transaction: BankTransaction) =>
  !isMovement(transaction) ||
  (transaction.financialEventType === 'CURRENCY_EXCHANGE' &&
    transaction.categorySource === 'MANUAL');

export const saysMoreInTotals = (transaction: BankTransaction) =>
  !isMovement(transaction) || transaction.bankAccountHidden || transaction.leftOutOfTotals;

export function inTotalsLabel(transaction: BankTransaction) {
  if (transaction.bankAccountHidden) return 'Hidden account';
  if (transaction.leftOutOfTotals) return 'Left out';
  return countedLabel(transaction);
}

function countedLabel({amount, category}: BankTransaction) {
  if (Number(amount) === 0) return 'No effect';
  if (Number(amount) < 0) return 'Spending';
  return category === 'REFUND' ? 'Refund' : 'Income';
}

export type TotalsChoice = 'counted' | 'own-transfer' | 'left-out';

export function storedTotalsChoice({leftOutOfTotals, ownTransfer}: BankTransaction): TotalsChoice {
  if (leftOutOfTotals) return 'left-out';
  return ownTransfer ? 'own-transfer' : 'counted';
}

const COUNTED_DETAIL = {
  Income: 'Added to your income',
  Spending: 'Added to your spending',
  Refund: 'Taken off your spending',
} as const;

function countedDetail(transaction: BankTransaction) {
  const label = countedLabel(transaction);
  if (label === 'No effect')
    return `An amount of ${formatMoney(0, transaction.currency)} doesn't change your totals.`;
  return transaction.amountInBaseCurrency === null ? 'Not counted yet' : COUNTED_DETAIL[label];
}

export function totalsChoices(
  transaction: BankTransaction,
): {choice: TotalsChoice; label: string; detail: [string, ...string[]]}[] {
  const evidence = transaction.ownTransfer?.evidence;
  const reason = evidence && evidence !== 'MANUAL' && formatOwnTransferEvidence(evidence);
  return [
    {
      choice: 'counted',
      label: countedLabel(transaction),
      detail: [countedDetail(transaction)],
    },
    {
      choice: 'own-transfer',
      label: 'Own transfer',
      detail: ['Between your accounts, not counted', ...(reason ? [reason] : [])],
    },
    {
      choice: 'left-out',
      label: 'Left out',
      detail: ['Stays in your list, not counted'],
    },
  ];
}

export function totalsChange(transaction: BankTransaction, choice: TotalsChoice) {
  const isOwnTransfer = Boolean(transaction.ownTransfer);
  const ownTransfer = choice === 'left-out' ? isOwnTransfer : choice === 'own-transfer';
  const leftOut = choice === 'left-out';
  return {
    ownTransfer: ownTransfer === isOwnTransfer ? undefined : ownTransfer,
    leftOut: leftOut === transaction.leftOutOfTotals ? undefined : leftOut,
  };
}

export function isStoredAs(transaction: BankTransaction, choice: TotalsChoice) {
  return Object.values(totalsChange(transaction, choice)).every((change) => change === undefined);
}

const CORRECTION_FAILURES = {
  failed: "Couldn't save the change. Nothing was changed.",
  unreachable: "Couldn't confirm the change was saved.",
} as const;

export const correctionFailure = (outcome: keyof typeof CORRECTION_FAILURES) =>
  CORRECTION_FAILURES[outcome];

export const correctionInPlace = (phase: CorrectionPhase): FailureInPlace => ({
  text: phase === 'failed' || phase === 'unreachable' ? correctionFailure(phase) : undefined,
  room: [CORRECTION_FAILURES.failed, CORRECTION_FAILURES.unreachable],
});

export const canUndo = (undo: UndoState) =>
  undo.kind === 'ready' ||
  undo.kind === 'undoing' ||
  undo.kind === 'failed' ||
  undo.kind === 'unknown';

const isSaved = (undo: UndoState) => undo.kind === 'ready' || undo.kind === 'unavailable';

const updated = (changed: number) =>
  changed === 0 ? NO_CHANGES : `${transactionCount(changed)} updated`;

export function correctionAnnouncement(undo: UndoState) {
  if (isSaved(undo)) return updated(undo.updated);
  if (undo.kind === 'undoing') return 'Undoing…';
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
  return `Undone, except ${transactionCount(undo.skipped)} that changed since.`;
}

const leftAsIsMessage = (undo: UndoState) =>
  isSaved(undo) && undo.leftAsIs > 0
    ? {
        text: `Saved. ${similarLeftAsIs(undo.leftAsIs)}`,
        spoken: `${updated(undo.updated)}. ${similarLeftAsIs(undo.leftAsIs)}`,
      }
    : null;

const undoReason = (undo: UndoState) =>
  undo.kind === 'unknown' ? `${undoMessage(undo)} Press Undo again.` : undoMessage(undo);

export type DetailsMessage = {
  text: string;
  spoken: string;
  failed: boolean;
  refreshFailure: string | null;
};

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
  const notRefreshed = refresh === 'failed' || refresh === 'retrying';
  const outcome = undo.kind === 'done' ? 'Undone.' : 'Saved.';
  const offline = !online && canUndo(undo);
  const leftAsIs = leftAsIsMessage(undo);
  const text = offline
    ? 'Connect to the internet to undo.'
    : (undoReason(undo) ?? leftAsIs?.text ?? (notRefreshed ? outcome : hint));
  if (text === null) return null;
  return {
    text,
    spoken: text === leftAsIs?.text ? leftAsIs.spoken : text,
    failed: !offline && (undo.kind === 'failed' || undo.kind === 'unknown'),
    refreshFailure: notRefreshed ? "Couldn't refresh the rest." : null,
  };
}

export const spokenMessage = ({spoken, refreshFailure}: DetailsMessage) =>
  [spoken, refreshFailure].filter(Boolean).join(' ');

const EVERY_MONTH = Array.from({length: 12}, (_, month) =>
  formatBankTransactionDate(`2026-${String(month + 1).padStart(2, '0')}-28`),
);

export const OPENS = {
  recurring: Repeat,
  merchant: FACETS.merchantGroup.icon,
  bankDetails: Landmark,
} satisfies Record<string, LucideIcon>;

export const RECURRING_ROOM = {
  words: dotted(['Monthly', 'Next expected 28 Sep 2026']),
  room: EVERY_MONTH.map((date) => dotted(['Every 4 weeks', `Next expected ${date}`])),
};
