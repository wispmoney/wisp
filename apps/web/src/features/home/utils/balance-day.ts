import type {BankConnection} from '@wisp/contracts';

import {accountBalance} from '@/features/accounts/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {localDate} from '@/features/dashboard/utils/month';

/**
 * The day every shown balance was known for: the oldest of theirs, so a total that holds an old balance says so. A synced account's is its bank's last full sync, since a bank may
 * report when the balance last changed; an imported account's is the day its file states, kept as midnight UTC.
 */
export function balanceDay(connections: readonly BankConnection[]) {
  const days = connections.flatMap((connection) => {
    const shown = connection.bankAccounts.filter(
      (account) => !account.isHidden && accountBalance(account),
    );
    if (shown.length === 0) return [];
    if (isFileConnection(connection))
      return shown.flatMap(({balanceUpdatedAt}) => balanceUpdatedAt?.slice(0, 10) ?? []);
    return connection.lastSuccessfulSyncAt
      ? [localDate(new Date(connection.lastSuccessfulSyncAt))]
      : [];
  });
  return days.length === 0 ? null : days.reduce((a, b) => (a < b ? a : b));
}
