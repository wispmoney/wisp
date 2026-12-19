import {type BankAccount, type BankConnection, bankNameKey} from '@wisp/contracts';

import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';

export const UNKNOWN_BANK = 'Unknown bank';

export function connectionName(connection: BankConnection) {
  return isFileConnection(connection) ? 'Imported files' : connection.aspspName;
}

export function accountBankName(account: BankAccount, connection: BankConnection) {
  return isFileConnection(connection) ? account.bankName : connection.aspspName;
}

export function accountDetail(account: BankAccount) {
  return accountSubline(account) || account.currency;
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
