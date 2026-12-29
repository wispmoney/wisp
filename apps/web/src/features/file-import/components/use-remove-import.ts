import {BANK_IMPORT_REQUEST_ERROR_COPY, type BankImportSummary} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {errorCode} from '@/utils/api';

import {useRemoveBankImport} from '../api/use-remove-bank-import';
import {removeDescription} from '../utils/import-format';
import {importAccountName, useKnownAccounts} from './use-known-accounts';

export const REMOVE_FAILED = "Couldn't delete the import. Try again.";

export function useRemoveImport() {
  const {removeBankImport, isPending} = useRemoveBankImport();
  const {known} = useKnownAccounts();

  const describe = (summary: BankImportSummary | undefined) =>
    removeDescription(
      {rowsAdded: summary?.rowsAdded},
      {intoSyncedAccount: !!summary?.accounts.some((account) => known.get(account.id)?.synced)},
    );

  const removedWith = (summary: BankImportSummary | undefined) =>
    (summary?.accounts ?? [])
      .filter(({removedWithImport}) => removedWithImport)
      .map((account) => ({id: account.id, name: importAccountName(account, known)}));

  const remove = async (summary: BankImportSummary) => {
    const id = `bank-import-removed-${summary.id}`;
    try {
      await removeBankImport(summary.id);
      return () => notice('Import deleted', {id});
    } catch (error) {
      const refusal = errorCode(error, ['import_not_found']);
      if (!refusal) throw error;
      const {title, description} = BANK_IMPORT_REQUEST_ERROR_COPY[refusal];
      return () => notice(title, {description, id});
    }
  };

  return {remove, describe, removedWith, isPending};
}
