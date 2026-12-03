import type {BankConnection, ImportReminder} from '@wisp/contracts';

import {accountName} from '@/features/banking/utils/bank-account-name';
import {importReminderAccounts} from '@/features/notifications/utils/import-reminder-accounts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What Home's to-do card shows of the import reminders: the out-of-date accounts, and whether the setup step to set a
 * reminder is done. The step is offered only to an owner with an imported account to remind about.
 */
export function reminderToDos(
  reminders: ImportReminder[],
  connections: BankConnection[],
  now: number,
) {
  const accounts = importReminderAccounts(reminders, connections);
  return {
    outOfDate: accounts.flatMap(
      ({reminder: {bankAccountId, outOfDate, lastImportedAt}, account}) =>
        outOfDate && lastImportedAt
          ? [
              {
                bankAccountId,
                name: accountName(account),
                days: Math.floor((now - Date.parse(lastImportedAt)) / DAY_MS),
              },
            ]
          : [],
    ),
    reminderSet:
      accounts.length === 0 ? undefined : accounts.some(({reminder}) => reminder.day !== null),
  };
}
