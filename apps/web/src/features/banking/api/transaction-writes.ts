import {type Query, type QueryClient, useQueryClient} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';
import {useSyncExternalStore} from 'react';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {
  HttpError,
  NetworkError,
  SessionChangedError,
  getSessionSignal,
  isReportedElsewhere,
} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {forgetLastBulkEdit} from './last-bulk-edit';
import {matchesBankTransactionFilters, replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

type TransactionId = BankTransaction['id'];
type WriteKind = 'category' | 'undo' | 'note' | 'tags' | 'totals' | 'transfer';
type WrittenIds = readonly TransactionId[] | 'any';
type Write = {kind: WriteKind; ids: WrittenIds; settled: Promise<void>};

export type TransactionWrite<Result> = {
  kind: WriteKind;
  ids: WrittenIds;
  send: () => Promise<Result>;
  stored?: (result: Result) => BankTransaction | undefined;
  refresh?: (result: Result) => unknown;
};

function createRecord() {
  let inFlight: readonly Write[] = [];
  const listeners = new Set<() => void>();
  const change = (next: readonly Write[]) => {
    inFlight = next;
    for (const listener of listeners) listener();
  };
  return {
    inFlight: () => inFlight,
    add: (write: Write) => change([...inFlight, write]),
    remove: (write: Write) => change(inFlight.filter((other) => other !== write)),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const records = new WeakMap<QueryClient, ReturnType<typeof createRecord>>();

function recordOf(queryClient: QueryClient) {
  const record = records.get(queryClient) ?? createRecord();
  records.set(queryClient, record);
  return record;
}

const CATEGORY_WRITES: readonly WriteKind[] = ['category', 'undo'];

const overlap = (one: WrittenIds, other: WrittenIds) =>
  one === 'any' || other === 'any' || one.some((id) => other.includes(id));

const DERIVED_ROOTS: readonly unknown[] = [
  bankQueryKeys.transactionsRoot,
  dashboardQueryKeys.root,
  merchantQueryKeys.root,
  recurringQueryKeys.root,
].map(([root]) => root);

const shows =
  (ids: WrittenIds) =>
  ({queryKey: [root, id]}: Query) =>
    DERIVED_ROOTS.includes(root) ||
    (root === bankQueryKeys.transactionRoot[0] && overlap(ids, [id as TransactionId]));

async function dropReadsInFlight(queryClient: QueryClient, ids: WrittenIds) {
  const dropped = queryClient
    .getQueryCache()
    .findAll({fetchStatus: 'fetching', predicate: shows(ids)});
  await Promise.all(
    dropped.map(({queryKey}) => queryClient.cancelQueries({queryKey, exact: true})),
  );
  return dropped;
}

async function sendAsNewestChange<Result>(
  queryClient: QueryClient,
  kind: WriteKind,
  send: () => Promise<Result>,
) {
  const replacesBulkUndo = kind !== 'undo';
  try {
    const result = await send();
    if (replacesBulkUndo) forgetLastBulkEdit(queryClient);
    return result;
  } catch (error) {
    if (replacesBulkUndo && mayHaveArrived(error)) forgetLastBulkEdit(queryClient);
    throw error;
  }
}

export async function writeTransactions<Result>(
  queryClient: QueryClient,
  {kind, ids, send, stored, refresh}: TransactionWrite<Result>,
): Promise<Result> {
  const record = recordOf(queryClient);
  const earlier = record.inFlight().filter((write) => overlap(write.ids, ids));
  let settle!: () => void;
  const write = {kind, ids, settled: new Promise<void>((resolve) => (settle = resolve))};
  const session = getSessionSignal();
  record.add(write);
  try {
    await Promise.all(earlier.map(({settled}) => settled));
    if (session.aborted) throw new SessionChangedError('Session changed');
    const result = await sendAsNewestChange(queryClient, kind, send);
    const updated = stored?.(result);
    const dropped = await dropReadsInFlight(queryClient, ids);
    if (updated) {
      queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
      replaceListedTransaction(
        queryClient,
        updated,
        (filters) =>
          !CATEGORY_WRITES.includes(kind) || matchesBankTransactionFilters(updated, filters),
      );
    }
    refresh?.(result);
    void queryClient.invalidateQueries({
      predicate: (query) =>
        dropped.includes(query) &&
        query.state.fetchStatus === 'idle' &&
        !(updated && query.queryKey.length === 2 && query.queryKey[1] === updated.id),
    });
    return result;
  } finally {
    record.remove(write);
    settle();
  }
}

export const mayHaveArrived = (error: unknown) =>
  !isReportedElsewhere(error) &&
  (error instanceof NetworkError || !(error instanceof HttpError) || error.status >= 500);

export function useIsWritingTransaction(kind: WriteKind, id: TransactionId) {
  const record = recordOf(useQueryClient());
  const isWriting = () =>
    record
      .inFlight()
      .some((write) => write.kind === kind && write.ids !== 'any' && write.ids.includes(id));
  return useSyncExternalStore(record.subscribe, isWriting, isWriting);
}
