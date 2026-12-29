import {type Query, type QueryClient, matchQuery} from '@tanstack/react-query';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';

import {IMPORT_REMINDERS_KEY} from './import-reminders';
import {invalidateBankDerivedData, isBankData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';

const CHANGED_LISTS = [
  bankQueryKeys.connections,
  bankQueryKeys.imports,
  bankQueryKeys.joinCandidates,
  IMPORT_REMINDERS_KEY,
  CURRENT_ACCOUNT_KEY,
];

const isChanged = (query: Query) =>
  isBankData(query) || CHANGED_LISTS.some((queryKey) => matchQuery({queryKey}, query));

// TanStack Query: invalidating joins a first read already on its way, unless that read is cancelled silently.
const dropFirstReads = (queryClient: QueryClient) =>
  queryClient.cancelQueries(
    {
      type: 'active',
      predicate: (query) => query.state.data === undefined && isChanged(query),
    },
    {revert: false, silent: true},
  );

export function invalidateAfterImportChange(queryClient: QueryClient) {
  void dropFirstReads(queryClient);
  return Promise.all([
    ...CHANGED_LISTS.map((queryKey) => queryClient.invalidateQueries({queryKey})),
    invalidateBankDerivedData(queryClient),
  ]);
}
