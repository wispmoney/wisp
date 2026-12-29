import {createAsyncStoragePersister} from '@tanstack/query-async-storage-persister';
import {type Query, type QueryClient, type QueryKey, onlineManager} from '@tanstack/react-query';
import {
  type PersistQueryClientOptions,
  type PersistRetryer,
  type PersistedClient,
} from '@tanstack/react-query-persist-client';
import type {Account} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {CURRENT_ACCOUNT_KEY, endPreviousSession} from '@/hooks/use-current-account';
import {hasLeftPage, onAccountChangeElsewhere} from '@/utils/api';
import {forgetConnectingBank} from '@/utils/connecting-bank';
import {clearKnownSizes} from '@/utils/known-sizes';
import {lastRefreshOf} from '@/utils/last-refresh';
import {forgetPagesBefore} from '@/utils/page-before';
import {forgetReturnPage} from '@/utils/return-page';
import {OFFLINE_LIMIT_MS, withinOfflineLimit} from '@/utils/saved-data';
import {reportSessionEnd} from '@/utils/session-end';
import {readStorage, writeStorage} from '@/utils/storage';
import {SAVED_DATA_KEY} from '@/utils/storage-keys';

// apps/web/docs/pwa.md, "Offline shell": query data is saved for offline use.
const RECENT_DATA_BUDGET = 2 * 1024 * 1024;
const savedBankDataRoots = new Map<unknown, 'kept' | 'recent'>([
  [bankQueryKeys.connections[0], 'kept'],
  [bankQueryKeys.reportingCurrency[0], 'kept'],
  [bankQueryKeys.transactionsRoot[0], 'recent'],
  [bankQueryKeys.transactionRoot[0], 'recent'],
  [dashboardQueryKeys.root[0], 'recent'],
]);
const savedQueryRoots = new Map<unknown, 'kept' | 'recent'>([
  [CURRENT_ACCOUNT_KEY[0], 'kept'],
  [bankQueryKeys.connectedBankLogos[0], 'kept'],
  [bankQueryKeys.bankLogoRoot[0], 'recent'],
  ['pending-email-change', 'kept'],
  [bankQueryKeys.closedTasks[0], 'kept'],
  ...savedBankDataRoots,
]);
const SAVE_FAILED_TOAST = 'offline-save-failed';
let saveFailedFor: string | undefined;

type SavedQuery = PersistedClient['clientState']['queries'][number];

const dataSizes = new WeakMap<object, number>();

function savedSize(query: SavedQuery) {
  const {data} = query.state;
  if (typeof data !== 'object' || data === null) return JSON.stringify(query).length;
  let dataSize = dataSizes.get(data);
  if (dataSize === undefined) {
    dataSize = JSON.stringify(data).length;
    dataSizes.set(data, dataSize);
  }
  const withoutData = JSON.stringify({...query, state: {...query.state, data: null}}).length;
  return withoutData - 'null'.length + dataSize;
}

export const isAccountQuery = ({queryKey}: {queryKey: QueryKey}) =>
  queryKey[0] === CURRENT_ACCOUNT_KEY[0];

export const isSavedBankData = ({queryKey}: {queryKey: QueryKey}) =>
  savedBankDataRoots.has(queryKey[0]);

function clearOfflineCache() {
  if (hasLeftPage()) return;
  if (saveFailedFor) notice.close(SAVE_FAILED_TOAST);
  saveFailedFor = undefined;
  writeStorage('local', SAVED_DATA_KEY, null);
}

export function clearSavedCopies() {
  clearOfflineCache();
  if (!hasLeftPage()) clearKnownSizes();
}

export function hasSavedAccount() {
  return readStorage('local', SAVED_DATA_KEY) !== null;
}

export function dropSavedData(queryClient: QueryClient, next: Account | null = null) {
  endPreviousSession(queryClient, next);
  queryClient.removeQueries({predicate: (query) => !isAccountQuery(query)});
  queryClient.setQueryData(CURRENT_ACCOUNT_KEY, null);
  clearSavedCopies();
}

export function createOfflinePersistence(
  queryClient: QueryClient,
  signOut: (options: {expired: boolean}) => void,
): Omit<PersistQueryClientOptions, 'queryClient'> {
  const cache = queryClient.getQueryCache();
  const isShown = ({queryHash}: SavedQuery) => !!cache.get(queryHash)?.getObserversCount();
  const readAt = ({
    queryHash,
    queryKey,
    state,
  }: Pick<Query, 'queryHash' | 'queryKey' | 'state'>) => {
    const query = isSavedBankData({queryKey}) && cache.get(queryHash);
    return query ? lastRefreshOf(query).readAt : state.dataUpdatedAt;
  };
  const isKept = (query: SavedQuery) =>
    savedQueryRoots.get(query.queryKey[0]) === 'kept' || isShown(query);

  let hasShownRecent = false;
  const withinBudget = (queries: SavedQuery[]) => {
    hasShownRecent ||= queries.some(
      (query) => savedQueryRoots.get(query.queryKey[0]) === 'recent' && isShown(query),
    );
    if (!hasShownRecent) return queries;
    const recent = queries
      .filter((query) => !isKept(query))
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
    let room = RECENT_DATA_BUDGET;
    const dropped = new Set<SavedQuery>();
    for (const query of recent) {
      if (room >= 0) room -= savedSize(query);
      if (room < 0) dropped.add(query);
    }
    return queries.filter((query) => !dropped.has(query));
  };

  // TanStack Query: the persister serializes the client, then stores that string.
  let serializedAccountId: string | undefined;
  const retry: PersistRetryer = ({persistedClient}) => {
    const queries = withinBudget(persistedClient.clientState.queries);
    const oldest = queries
      .filter((query) => !isKept(query))
      .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt)[0];
    if (!oldest) {
      if (saveFailedFor !== serializedAccountId)
        notice.warning("Can't save data for offline use", {
          id: SAVE_FAILED_TOAST,
          description: "Your browser didn't allow it. What you open now may not work offline.",
          stays: true,
        });
      saveFailedFor = serializedAccountId;
      return undefined;
    }
    return {
      ...persistedClient,
      clientState: {
        ...persistedClient.clientState,
        queries: queries.filter((query) => query !== oldest),
      },
    };
  };

  onAccountChangeElsewhere((signedInAccountId, {expired}) => {
    const account = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    if (account) {
      if (account.id !== signedInAccountId) signOut({expired});
      return;
    }
    if (!signedInAccountId) reportSessionEnd();
    if (!signedInAccountId && !expired) {
      forgetReturnPage();
      forgetPagesBefore();
      forgetConnectingBank();
    }
    if (queryClient.isFetching({queryKey: CURRENT_ACCOUNT_KEY}))
      void queryClient
        .cancelQueries({queryKey: CURRENT_ACCOUNT_KEY})
        .then(() => queryClient.refetchQueries({queryKey: CURRENT_ACCOUNT_KEY}));
  });
  window.setInterval(() => {
    const account = queryClient.getQueryState(CURRENT_ACCOUNT_KEY);
    if (account?.data && !withinOfflineLimit(account.dataUpdatedAt)) {
      if (onlineManager.isOnline())
        void queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
      else dropSavedData(queryClient);
    }
  }, 60_000);
  const persister = createAsyncStoragePersister({
    key: SAVED_DATA_KEY,
    throttleTime: 1000,
    retry,
    deserialize: (value) => {
      const saved = JSON.parse(value) as PersistedClient;
      const isOnline = onlineManager.isOnline();
      saved.clientState.queries = saved.clientState.queries
        .filter((query) => withinOfflineLimit(query.state.dataUpdatedAt))
        .map((query) =>
          isOnline ? {...query, state: {...query.state, isInvalidated: true}} : query,
        );
      if (!saved.clientState.queries.some(isAccountQuery)) {
        clearOfflineCache();
        saved.clientState.queries = [];
      }
      return saved;
    },
    storage: {
      getItem: (key) => readStorage('local', key),
      removeItem: clearOfflineCache,
      setItem: (key, value) => {
        const account = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
        if (hasLeftPage() || !account || account.id !== serializedAccountId) return;
        localStorage.setItem(key, value);
        if (saveFailedFor) notice.close(SAVE_FAILED_TOAST);
        saveFailedFor = undefined;
      },
    },
    serialize: (client) => {
      const queries = withinBudget(
        client.clientState.queries.map((query) => ({
          ...query,
          state: {
            ...query.state,
            dataUpdatedAt: readAt(query),
            status: 'success',
            error: null,
            fetchFailureReason: null,
          },
        })),
      );
      serializedAccountId = (queries.find(isAccountQuery)?.state.data as Account | undefined)?.id;
      return JSON.stringify({...client, clientState: {...client.clientState, queries}});
    },
  });
  return {
    persister,
    maxAge: OFFLINE_LIMIT_MS,
    buster: 'wisp-offline-v12',
    dehydrateOptions: {
      shouldDehydrateMutation: () => false,
      shouldDehydrateQuery: (query) =>
        savedQueryRoots.has(query.queryKey[0]) &&
        !(query.meta?.background && savedQueryRoots.get(query.queryKey[0]) === 'recent') &&
        query.state.data != null &&
        withinOfflineLimit(readAt(query)),
    },
  };
}
