import {type BankAccount, type BankConnection, bankNameKey} from '@wisp/contracts';

import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';

export const UNKNOWN_BANK = 'Unknown bank';

export function connectionName(connection: BankConnection) {
  return isFileConnection(connection) ? 'Imported files' : connection.aspspName;
}

/** The bank an account is held at, as Accounts groups it: its connection's for a synced one. */
export function accountBankName(account: BankAccount, connection: BankConnection) {
  return isFileConnection(connection) ? account.bankName : connection.aspspName;
}

/** Type and number, or the currency when the account names neither. */
export function accountDetail(account: BankAccount) {
  return accountSubline(account) || account.currency;
}

/**
 * A headline balance's classes: one line, a size smaller once it runs past 12 characters, so a figure such as
 * "-€1,234,567,890.12" stays whole on a 320px phone instead of breaking after its sign.
 */
export function headlineFigure(text: string) {
  return cn(
    'numeric font-semibold tracking-tight whitespace-nowrap',
    text.length > 12 ? 'text-2xl' : 'text-3xl',
  );
}

/** The banks the owner already has: their synced banks and the banks of their imported accounts, by name. */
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
