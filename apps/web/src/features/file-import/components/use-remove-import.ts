import type {BankImportSummary} from '@wisp/contracts';
import {toast} from 'sonner';

import {useImportReminders} from '@/features/notifications/api/use-import-reminders';
import {HttpError, wasToasted} from '@/utils/api';

import {useRemoveBankImport} from '../api/use-remove-bank-import';
import {removeDescription} from '../utils/import-format';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

const REMOVE_FAILED = "Couldn't remove the import";

export function useRemoveImport() {
  const {removeBankImport, isPending} = useRemoveBankImport();
  const known = useKnownAccounts();
  const {data: reminders} = useImportReminders();

  const describe = (summary: BankImportSummary) =>
    removeDescription(summary, {
      intoSyncedAccount: summary.accounts.some((account) => known.get(account.id)?.synced),
      nameOf: (account) => importAccountName(account, known),
      remindedOf: (account) =>
        !!reminders?.some(({bankAccountId, day}) => bankAccountId === account.id && day !== null),
    });

  /** Removes the import, also when another tab removed it first, with its toast; a failure is thrown. */
  const removeOrThrow = async (summary: BankImportSummary) => {
    try {
      await removeBankImport(summary.id);
      toast.success('Import removed', {id: `bank-import-removed-${summary.id}`});
    } catch (error) {
      // The API only finds imports that still exist.
      if (!(error instanceof HttpError && error.status === 404)) throw error;
      toast.info('This import was already removed', {id: `bank-import-removed-${summary.id}`});
    }
  };

  const remove = async (summary: BankImportSummary) => {
    try {
      await removeOrThrow(summary);
      return true;
    } catch (error) {
      if (!wasToasted(error))
        toast.error(REMOVE_FAILED, {
          description: 'Try again in a moment.',
          id: `bank-import-remove-failed-${summary.id}`,
        });
      return false;
    }
  };

  return {remove, describe, isPending};
}
