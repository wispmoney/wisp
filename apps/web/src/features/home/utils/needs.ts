import type {BankConnection, BankTransactionReviewCounts} from '@wisp/contracts';

import {daysUntil} from '@/features/accounts/utils/account-freshness';
import {
  isConnectedBank,
  isConsentEndingSoon,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';

import type {reminderToDos} from './reminder-to-dos';

export type Need =
  | {kind: 'reconnect'; id: string; connection: BankConnection}
  | {kind: 'ending'; id: string; connection: BankConnection; ends: string}
  | {kind: 'import'; id: string; name: string; days: number}
  | {kind: 'uncategorized'; count: number}
  | {kind: 'waiting'; count: number; until: string; last: string}
  | {kind: 'reminder'}
  | {kind: 'install'};

/** What needs the owner, most pressing first: what has stopped or is about to, what is out of date, then what can wait. */
export function needsOf({
  connections,
  now,
  reminders,
  counts,
  waitingClosed,
  reminderStep,
  install,
}: {
  /** Banks the account may sync; empty without bank sync. */
  connections: BankConnection[];
  now: number;
  reminders: ReturnType<typeof reminderToDos>;
  counts: BankTransactionReviewCounts;
  waitingClosed: boolean;
  reminderStep: boolean;
  install: boolean;
}): Need[] {
  const needs: Need[] = connections
    .filter((connection) => isConnectedBank(connection) && isReauthorizationRequired(connection))
    .map((connection) => ({kind: 'reconnect', id: connection.id, connection}));
  for (const connection of connections) {
    const until = isConsentEndingSoon(connection) && connection.consentValidUntil;
    if (until)
      needs.push({kind: 'ending', id: connection.id, connection, ends: daysUntil(until, now)});
  }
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
