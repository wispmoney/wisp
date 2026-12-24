import {BANK_IMPORT_REQUEST_ERROR_COPY, type BankImportSummary} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {useImportReminders} from '@/features/banking/api/import-reminders';
import {errorCode, wasToasted} from '@/utils/api';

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

  const removeOrThrow = async (summary: BankImportSummary) => {
    try {
      await removeBankImport(summary.id);
      notice('Import removed', {id: `bank-import-removed-${summary.id}`});
    } catch (error) {
      const refusal = errorCode(error, ['import_not_found']);
      if (!refusal) throw error;
      const {title, description} = BANK_IMPORT_REQUEST_ERROR_COPY[refusal];
      notice(title, {description, id: `bank-import-removed-${summary.id}`});
    }
  };

  const remove = async (summary: BankImportSummary) => {
    try {
      await removeOrThrow(summary);
      return true;
    } catch (error) {
      if (!wasToasted(error))
        notice.failure(REMOVE_FAILED, {
          description: 'Try again in a moment.',
          id: `bank-import-remove-failed-${summary.id}`,
        });
      return false;
    }
  };

  return {remove, describe, isPending};
}
