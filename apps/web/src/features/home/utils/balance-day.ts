import type {BankConnection} from '@wisp/contracts';

import {accountBalance} from '@/features/accounts/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {localDate} from '@/features/dashboard/utils/month';

/**
 * The days the shown balances were known for, null without any: the oldest dates their total, so one that holds an old
 * balance says so, and the newest is as far as the total moved. A synced account's is its bank's last full sync, since
 * a bank may report when the balance last changed; an imported account's is the day its file states, kept as midnight
 * UTC.
 */
export function balanceDays(connections: readonly BankConnection[]) {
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
  if (days.length === 0) return null;
  days.sort();
  return {oldest: days[0], newest: days[days.length - 1]};
}
