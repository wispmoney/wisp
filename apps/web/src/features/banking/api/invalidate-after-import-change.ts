import {type Query, type QueryClient, matchQuery, noop} from '@tanstack/react-query';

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

const invalidatingRestarts = (query: Query) => query.isActive() && query.state.data !== undefined;

// TanStack Query: invalidating leaves a first read or an unwatched one running, and its old answer then counts as new.
function restartReadsUnderWay(queryClient: QueryClient) {
  const underWay = queryClient.getQueryCache().findAll({
    predicate: (query) =>
      query.state.fetchStatus !== 'idle' && isChanged(query) && !invalidatingRestarts(query),
  });
  for (const query of underWay) {
    void query.cancel({silent: true});
    query.fetch().catch(noop);
  }
}

export function invalidateAfterImportChange(queryClient: QueryClient) {
  restartReadsUnderWay(queryClient);
  return Promise.all([
    ...CHANGED_LISTS.map((queryKey) => queryClient.invalidateQueries({queryKey})),
    invalidateBankDerivedData(queryClient),
  ]);
}
