import type {
  QueryCache,
  QueryCacheNotifyEvent,
  QueryClient,
  QueryKey,
  QueryState,
} from '@tanstack/react-query';

import {HttpError} from '@/utils/api';

type LastRefresh = {readAt: number; hasFailed: boolean};
type Known = LastRefresh & {storedAt: number};
type Update = Extract<QueryCacheNotifyEvent, {type: 'updated'}>['action'];

const NEVER_READ: Known = {readAt: 0, hasFailed: false, storedAt: 0};

const lastRefreshes = new WeakMap<object, Known>();

export const lastRefreshOf = (query: object): LastRefresh => lastRefreshes.get(query) ?? NEVER_READ;

const isGone = (error: unknown) => error instanceof HttpError && error.status === 404;

function afterUpdate(known: Known, action: Update, {dataUpdatedAt, fetchMeta}: QueryState): Known {
  const wholeRead = {readAt: dataUpdatedAt, hasFailed: false, storedAt: dataUpdatedAt};
  const isNextPage = !!fetchMeta?.fetchMore;
  switch (action.type) {
    case 'success': {
      const isPart = action.manual ? action.dataUpdatedAt === undefined : isNextPage;
      return isPart && known.readAt ? {...known, storedAt: dataUpdatedAt} : wholeRead;
    }
    case 'error':
      return isNextPage ? known : {...known, hasFailed: !isGone(action.error)};
    case 'setState':
      return dataUpdatedAt === known.storedAt ? known : wholeRead;
    default:
      return known;
  }
}

// apps/web/docs/pwa.md, "When a page can't be shown": the time a list was read is set together with its data.
export function trackRefreshes(cache: QueryCache) {
  cache.subscribe((event) => {
    if (event.type === 'added') {
      const {dataUpdatedAt} = event.query.state;
      lastRefreshes.set(event.query, {
        ...NEVER_READ,
        readAt: dataUpdatedAt,
        storedAt: dataUpdatedAt,
      });
    } else if (event.type === 'updated') {
      const known = lastRefreshes.get(event.query) ?? NEVER_READ;
      lastRefreshes.set(event.query, afterUpdate(known, event.action, event.query.state));
    }
  });
}

export const storeAnswer = (queryClient: QueryClient, queryKey: QueryKey, answer: unknown) =>
  queryClient.setQueryData(queryKey, answer, {updatedAt: Date.now()});
