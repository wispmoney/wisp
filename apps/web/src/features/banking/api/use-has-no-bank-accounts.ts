import {useQuery} from '@tanstack/react-query';

import {PAGE_LOADED_AT} from '@/hooks/use-current-account';

import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

/**
 * Whether the owner is known to have no bank account, and so no transactions, from the connections the shell loads
 * anyway. Connections saved by an earlier visit, or changed here since they were read, prove nothing: an account may
 * have been added since.
 */
export function useHasNoBankAccounts() {
  // Never stale by age, so stale means a change here asked for them again.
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
