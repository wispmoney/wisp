import type {BankConnection, ImportReminder} from '@wisp/contracts';

import {importReminderAccounts} from '@/features/notifications/utils/import-reminder-accounts';

const DAY_MS = 24 * 60 * 60 * 1000;

export function reminderToDos(
  reminders: ImportReminder[],
  connections: BankConnection[],
  now: number,
  names: ReadonlyMap<string, string>,
) {
  const accounts = importReminderAccounts(reminders, connections);
  return {
    outOfDate: accounts.flatMap(({reminder: {bankAccountId, outOfDate, lastImportedAt}}) =>
      outOfDate && lastImportedAt
        ? [
            {
              bankAccountId,
              importedAt: lastImportedAt,
              name: names.get(bankAccountId)!,
              days: Math.floor((now - Date.parse(lastImportedAt)) / DAY_MS),
            },
          ]
        : [],
    ),
    reminderSet:
      accounts.length === 0 ? undefined : accounts.some(({reminder}) => reminder.day !== null),
  };
}
