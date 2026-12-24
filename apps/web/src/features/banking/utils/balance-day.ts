import type {BankConnection} from '@wisp/contracts';

import {localDate} from '@/utils/month';

import {accountBalance} from './account-groups';
import {isFileConnection} from './bank-sync-status';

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
