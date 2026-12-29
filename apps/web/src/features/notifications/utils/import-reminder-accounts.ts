import type {BankAccount, BankConnection, ImportReminder} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';

export type ImportReminderAccount = {reminder: ImportReminder; account: BankAccount};

export function importReminderAccounts(
  reminders: ImportReminder[],
  connections: BankConnection[],
): ImportReminderAccount[] {
  const accounts = new Map(
    connections.flatMap(({bankAccounts}) => bankAccounts.map((account) => [account.id, account])),
  );
  return reminders.flatMap((reminder) => {
    const account = accounts.get(reminder.bankAccountId);
    return account ? [{reminder, account}] : [];
  });
}

export const lacksShownAccount = (reminders: ImportReminder[], connections: BankConnection[]) =>
  connections
    .filter(isFileConnection)
    .flatMap(({bankAccounts}) => bankAccounts)
    .some(
      ({id, isHidden}) => !isHidden && !reminders.some(({bankAccountId}) => bankAccountId === id),
    );
