import {type BankAccount, type BankConnection, bankNameKey} from '@wisp/contracts';

import {accountSubline, besideName} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';

export function connectionName(connection: BankConnection) {
  return isFileConnection(connection) ? 'Imported files' : connection.aspspName;
}

export function accountDetail(account: BankAccount, name: string) {
  return accountSubline(account, name) || besideName(name, [account.currency]);
}

export function ownerBanks(connections: BankConnection[]) {
  const names = new Map<string, string>();
  for (const connection of connections) {
    if (!isFileConnection(connection))
      names.set(bankNameKey(connection.aspspName), connection.aspspName);
    for (const {bankName} of connection.bankAccounts)
      if (bankName?.trim() && !names.has(bankNameKey(bankName)))
        names.set(bankNameKey(bankName), bankName);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}
