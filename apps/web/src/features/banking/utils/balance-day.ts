import type {BankConnection} from '@wisp/contracts';

import {accountBalance} from '@/features/accounts/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {localDate} from '@/features/dashboard/utils/month';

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
