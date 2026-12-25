import type {QueryClient, QueryKey, QueryState} from '@tanstack/react-query';

import {HttpError} from '@/utils/api';

type Read = {state: Pick<QueryState, 'dataUpdatedAt' | 'fetchMeta'>};
type LastRefresh = {readAt: number; hasFailed: boolean};

const lastRefreshes = new WeakMap<object, LastRefresh>();

const loadsAnotherPage = ({state}: Read) => !!state.fetchMeta?.fetchMore;

const isGone = (error: Error) => error instanceof HttpError && error.status === 404;

export const lastRefreshOf = (read: Read): LastRefresh =>
  lastRefreshes.get(read) ?? {readAt: read.state.dataUpdatedAt, hasFailed: false};

const noteWholeAnswer = (read: Read) =>
  lastRefreshes.set(read, {readAt: read.state.dataUpdatedAt, hasFailed: false});

export function noteGoodRefresh(read: Read) {
  if (!loadsAnotherPage(read)) noteWholeAnswer(read);
}

export function noteFailedRefresh(read: Read, error: Error) {
  if (loadsAnotherPage(read)) return;
  lastRefreshes.set(read, {...lastRefreshOf(read), hasFailed: !isGone(error)});
}

export function storeAnswer(queryClient: QueryClient, queryKey: QueryKey, answer: unknown) {
  queryClient.setQueryData(queryKey, answer);
  const read = queryClient.getQueryCache().find({queryKey, exact: true});
  if (read) noteWholeAnswer(read);
}
