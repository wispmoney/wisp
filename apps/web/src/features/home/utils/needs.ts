import type {BankConnection, BankTransactionReviewCounts} from '@wisp/contracts';

import {
  isConnectedBank,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';

import type {reminderToDos} from './reminder-to-dos';

export type Need =
  | {kind: 'reconnect'; id: string; connection: BankConnection}
  | {kind: 'import'; id: string; name: string; days: number}
  | {kind: 'uncategorized'; count: number}
  | {kind: 'waiting'; count: number; until: string; last: string}
  | {kind: 'reminder'}
  | {kind: 'install'};

/** What needs the owner, most pressing first: what has stopped, what is out of date, then what can wait. */
export function needsOf({
  connections,
  reminders,
  counts,
  waitingClosed,
  reminderStep,
  install,
}: {
  /** Banks the account may sync; empty without bank sync. */
  connections: BankConnection[];
  reminders: ReturnType<typeof reminderToDos>;
  counts: BankTransactionReviewCounts;
  waitingClosed: boolean;
  reminderStep: boolean;
  install: boolean;
}): Need[] {
  const needs: Need[] = connections
    .filter((connection) => isConnectedBank(connection) && isReauthorizationRequired(connection))
    .map((connection) => ({kind: 'reconnect', id: connection.id, connection}));
  for (const {bankAccountId, name, days} of reminders.outOfDate)
    needs.push({kind: 'import', id: bankAccountId, name, days});
  if (counts.uncategorized > 0) needs.push({kind: 'uncategorized', count: counts.uncategorized});
  if (counts.waitingUntil && !waitingClosed)
    needs.push({
      kind: 'waiting',
      count: counts.waiting,
      until: counts.waitingUntil,
      last: counts.waitingLast ?? counts.waitingUntil,
    });
  if (reminderStep && reminders.reminderSet === false) needs.push({kind: 'reminder'});
  if (install) needs.push({kind: 'install'});
  return needs;
}
