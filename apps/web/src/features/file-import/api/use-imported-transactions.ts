import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

export function useImportedTransactions(importId: string, search: string) {
  const filters = {'filter[bankImportId]': importId, ...(search && {'filter[search]': search})};
  return useTransactionPages(bankQueryKeys.importedTransactions(importId, search), filters, {
    pageSize: 50,
    keepPrevious: true,
  });
}
