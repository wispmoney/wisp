import type {BankAccount, BankConnection} from '@wisp/contracts';

import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';

export function connectionName(connection: BankConnection) {
  return isFileConnection(connection) ? 'Imported files' : connection.aspspName;
}

export function accountSource(account: BankAccount, connection: BankConnection, bankSync: boolean) {
  const files = isFileConnection(connection);
  return [
    !files && connection.aspspName,
    accountSubline(account) || account.currency,
    files ? 'imported files' : bankSync && 'live sync',
  ]
    .filter(Boolean)
    .join(' · ');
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
