import type {BankAccount, BankConnection, ImportReminder} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {compareLists} from '@/utils/knowledge';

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

const NOTHING_LACKS = {lacksReminder: false, lacksAccount: false, differ: false};

export function compareWithAccounts(
  reminders: ImportReminder[] | undefined,
  connections: BankConnection[] | undefined,
) {
  if (!reminders || !connections) return NOTHING_LACKS;
  const shownFiles = connections
    .filter(isFileConnection)
    .flatMap(({bankAccounts}) => bankAccounts.filter(({isHidden}) => !isHidden));
  const {isFirstOlder, isSecondOlder, differ} = compareLists(
    {ids: reminders.map(({bankAccountId}) => bankAccountId)},
    {
      ids: connections.flatMap(({bankAccounts}) => bankAccounts.map(({id}) => id)),
      expected: shownFiles.map(({id}) => id),
    },
  );
  return {lacksReminder: isFirstOlder, lacksAccount: isSecondOlder, differ};
}
