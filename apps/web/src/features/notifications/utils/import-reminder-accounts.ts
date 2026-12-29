import type {BankAccount, BankConnection, ImportReminder} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {listsDiffer} from '@/utils/knowledge';

export type ImportReminderAccount = {reminder: ImportReminder; account: BankAccount};

const shownImported = (connections: BankConnection[]) =>
  connections
    .filter(isFileConnection)
    .flatMap(({bankAccounts}) => bankAccounts.filter(({isHidden}) => !isHidden));

export function importReminderAccounts(
  reminders: ImportReminder[],
  connections: BankConnection[],
): ImportReminderAccount[] {
  const accounts = new Map(shownImported(connections).map((account) => [account.id, account]));
  return reminders.flatMap((reminder) => {
    const account = accounts.get(reminder.bankAccountId);
    return account ? [{reminder, account}] : [];
  });
}

export const remindersDiffer = (
  reminders: ImportReminder[] | undefined,
  connections: BankConnection[] | undefined,
) =>
  reminders !== undefined &&
  connections !== undefined &&
  listsDiffer(
    reminders.map(({bankAccountId}) => bankAccountId),
    shownImported(connections).map(({id}) => id),
  );
