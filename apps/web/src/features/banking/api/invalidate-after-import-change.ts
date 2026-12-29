import type {QueryClient} from '@tanstack/react-query';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';

import {IMPORT_REMINDERS_KEY} from './import-reminders';
import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';

export function invalidateAfterImportChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({queryKey: bankQueryKeys.connections}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.imports}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.joinCandidates}),
    queryClient.invalidateQueries({queryKey: IMPORT_REMINDERS_KEY}),
    queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
    invalidateBankDerivedData(queryClient),
  ]);
}
