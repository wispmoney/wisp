import {type BankAccount, type BankConnection, UNKNOWN_BANK, bankNameKey} from '@wisp/contracts';

import {accountSubline, besideName} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';

export function connectionName(connection: BankConnection) {
  return isFileConnection(connection) ? 'Imported files' : connection.aspspName;
}

export function accountBankName(account: Pick<BankAccount, 'bankName'>) {
  return account.bankName ?? UNKNOWN_BANK;
}

export function accountDetail(account: BankAccount, name: string) {
  return accountSubline(account, name) || besideName(name, [account.currency]);
}

export function headlineFigure(text: string) {
  return cn(
    'numeric font-semibold tracking-tight whitespace-nowrap',
    text.length > 12 ? 'text-2xl' : 'text-3xl',
  );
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
