import type {BankAccount, BankConnection, ImportReminder} from '@wisp/contracts';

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
