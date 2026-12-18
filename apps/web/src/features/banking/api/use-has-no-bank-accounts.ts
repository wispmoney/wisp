import {useQuery} from '@tanstack/react-query';

import {PAGE_LOADED_AT} from '@/hooks/use-current-account';

import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export function useHasNoBankAccounts() {
  const {data, dataUpdatedAt, isStale} = useQuery({
    ...bankConnectionsQueryOptions,
    staleTime: Infinity,
  });
  return (
    data !== undefined &&
    dataUpdatedAt >= PAGE_LOADED_AT &&
    !isStale &&
    data.every((connection) => connection.bankAccounts.length === 0)
  );
}
