import type {Query, QueryClient} from '@tanstack/react-query';
import type {BankConnection} from '@wisp/contracts';

import {failedFirstFetch, hasReceivedNothing, isOnFirstFetch} from '../utils/first-fetch';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {merchantQueryKeys} from './merchant-query-keys';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

const DERIVED_ROOTS: readonly unknown[] = [
  dashboardQueryKeys.root,
  bankQueryKeys.transactionsRoot,
  bankQueryKeys.transactionRoot,
  recurringQueryKeys.root,
  merchantQueryKeys.root,
  bankQueryKeys.reportingCurrency,
].map(([root]) => root);

export const isBankData = ({queryKey: [root]}: Pick<Query, 'queryKey'>) =>
  root === bankQueryKeys.connections[0] || DERIVED_ROOTS.includes(root);

type Refreshed = {exceptTransactionId?: string};

const derivedExcept =
  (transactionId: string | undefined) =>
  ({queryKey: [root, id]}: Query) =>
    DERIVED_ROOTS.includes(root) &&
    !(root === bankQueryKeys.transactionRoot[0] && id === transactionId);

export function invalidateBankDerivedData(
  queryClient: QueryClient,
  {exceptTransactionId}: Refreshed = {},
) {
  const connections = queryClient.getQueryData<BankConnection[]>(bankQueryKeys.connections);
  const predicate = derivedExcept(exceptTransactionId);
  const isFirstData = connections !== undefined && hasReceivedNothing(connections);
  if (isFirstData) queryClient.removeQueries({type: 'inactive', predicate});
  if (isFirstData && connections.some(failedFirstFetch) && !connections.some(isOnFirstFetch))
    return queryClient.resetQueries({predicate});
  return queryClient.invalidateQueries({predicate});
}

export async function refreshBankDerivedData(
  queryClient: QueryClient,
  {exceptTransactionId}: Refreshed = {},
): Promise<'refreshed' | 'failed'> {
  const startedAt = Date.now();
  await invalidateBankDerivedData(queryClient, {exceptTransactionId});
  const failed = queryClient
    .getQueryCache()
    .findAll({type: 'active', predicate: derivedExcept(exceptTransactionId)})
    .some(({state}) => state.status === 'error' && state.errorUpdatedAt >= startedAt);
  return failed ? 'failed' : 'refreshed';
}
