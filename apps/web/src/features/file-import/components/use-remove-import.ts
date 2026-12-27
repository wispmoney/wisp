import {BANK_IMPORT_REQUEST_ERROR_COPY, type BankImportSummary} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {useImportReminders} from '@/features/banking/api/import-reminders';
import {errorCode} from '@/utils/api';

import {useRemoveBankImport} from '../api/use-remove-bank-import';
import {removeDescription, stoppedReminders} from '../utils/import-format';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

export const REMOVE_FAILED = "Couldn't remove the import. Try again.";

export function useRemoveImport() {
  const {removeBankImport, isPending} = useRemoveBankImport();
  const {known} = useKnownAccounts();
  const {data: reminders} = useImportReminders();

  const describe = (summary: BankImportSummary) =>
    removeDescription(summary, {
      intoSyncedAccount: summary.accounts.some((account) => known.get(account.id)?.synced),
    });

  const removedWith = (summary: BankImportSummary) => {
    const accounts = summary.accounts
      .filter(({removedWithImport}) => removedWithImport)
      .map((account) => ({id: account.id, name: importAccountName(account, known)}));
    const reminded = accounts.filter(({id}) =>
      reminders?.some(({bankAccountId, day}) => bankAccountId === id && day !== null),
    );
    return {
      accounts,
      reminder: stoppedReminders(
        reminded.map(({name}) => name),
        accounts.length,
      ),
    };
  };

  const remove = async (summary: BankImportSummary) => {
    const id = `bank-import-removed-${summary.id}`;
    try {
      await removeBankImport(summary.id);
      return () => notice('Import removed', {id});
    } catch (error) {
      const refusal = errorCode(error, ['import_not_found']);
      if (!refusal) throw error;
      const {title, description} = BANK_IMPORT_REQUEST_ERROR_COPY[refusal];
      return () => notice(title, {description, id});
    }
  };

  return {remove, describe, removedWith, isPending};
}
