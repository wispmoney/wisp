import {useQuery} from '@tanstack/react-query';

import {loadedThisPage} from '@/utils/saved-data';

import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export function useHasNoBankAccounts() {
  const {data, dataUpdatedAt, isStale} = useQuery({
    ...bankConnectionsQueryOptions,
    staleTime: Infinity,
  });
  return (
    data !== undefined &&
    loadedThisPage(dataUpdatedAt) &&
    !isStale &&
    data.every((connection) => connection.bankAccounts.length === 0)
  );
}
