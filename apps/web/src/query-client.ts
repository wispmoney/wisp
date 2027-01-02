import {
  type DefaultError,
  type FetchQueryOptions,
  MutationCache,
  type Query,
  QueryCache,
  QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type {RegisteredRouter} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY, wasSavedSessionShown} from '@/hooks/use-current-account';
import {
  EmailNotVerifiedError,
  SessionChangedError,
  SessionExpiredError,
  announceAccountChange,
  beginLogout,
  changeSession,
  completePendingLogout,
  isAuthError,
  isSignedOut,
  leavePage,
  reportRateLimit,
  reportSessionExpired,
} from '@/utils/api';
import {demoSource, forgetDemo, rememberDemo} from '@/utils/demo-source';
import {trackRefreshes} from '@/utils/last-refresh';
import {clearSavedCopies, dropSavedData, isAccountQuery} from '@/utils/offline-storage';
import {pageLanded} from '@/utils/page-changes';
import {HttpError} from '@/utils/request-errors';
import {forgetReturnPage, keepPageForLogin} from '@/utils/return-page';
import {OFFLINE_LIMIT_MS, loadedThisPage} from '@/utils/saved-data';
import type {SourceTagSearch} from '@/utils/source-tag';
import {forgetTabVisit, noteTabAccount} from '@/utils/tab-account';
import {confirmSaved} from '@/utils/vibration';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {savesChange?: boolean};
  }
}

type Pages = {router: RegisteredRouter; shownAddress: () => string};
let connected: Pages | undefined;

export function connectPages(pages: Pages) {
  connected = pages;
}

function pages() {
  if (!connected) throw new Error('connectPages comes before the first request');
  return connected;
}

function changeAccount(account: Account | null) {
  const {router} = pages();
  changeSession(!!account);
  if (account && !account.isDemo) forgetDemo();
  void queryClient.cancelQueries();
  dropSavedData(queryClient, account);
  if (account) queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account);
  router.update({
    context: {
      ...router.options.context,
      isAuthenticated: !!account,
      isEmailVerified: !!account?.isEmailVerified,
      isDemo: !!account?.isDemo,
    },
  });
}

function rememberPageShown() {
  const account = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  if (!account) return;
  if (noteTabAccount(account).isAnother) forgetTabVisit();
  else keepPageForLogin({href: pages().shownAddress()});
}

export function startAfreshForAnother(account: Account) {
  if (noteTabAccount(account).isAnother)
    void pages().router.navigate({to: '/', replace: true, ignoreBlocker: true});
}

export function signIn(account: Account) {
  noteTabAccount(account);
  forgetReturnPage();
  changeAccount(account);
  announceAccountChange(account.id);
}

const isInDemo = () => !!queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.isDemo;

function signOutOfDemo({expired}: {expired: boolean}) {
  const {router} = pages();
  forgetTabVisit();
  changeAccount(null);
  if (expired) void router.invalidate();
  else void router.navigate({to: '/login', search: demoSource()});
}

export function leaveForDemo(source: SourceTagSearch) {
  forgetTabVisit();
  changeAccount(null);
  rememberDemo(source);
  announceAccountChange(null);
}

export function leaveDemoBehind() {
  forgetDemo();
  forgetTabVisit();
  clearSavedCopies();
  announceAccountChange(null);
  leavePage();
}

export function signOutHere({expired = false} = {}) {
  if (isInDemo()) return signOutOfDemo({expired});
  if (expired) rememberPageShown();
  else forgetTabVisit();
  changeAccount(null);
  void pages().router.navigate({to: '/login', replace: expired});
}

export function endDemoForSignUp() {
  beginLogout();
  forgetTabVisit();
  changeAccount(null);
  announceAccountChange(null);
  void completePendingLogout().catch(() => {});
}

export function signOut({expired = false} = {}) {
  const endsDemo = isInDemo() && !expired;
  signOutHere({expired});
  if (endsDemo) forgetDemo();
  announceAccountChange(null, {expired});
}

export function endExpiredSession() {
  if (isSignedOut()) return;
  reportSessionExpired();
  signOut({expired: true});
}

// TanStack Router: a thrown redirect takes effect only from a route's beforeLoad or loader.
const handleAuthError = (error: Error) => {
  if (error instanceof SessionExpiredError) {
    if (!isSignedOut()) signOut({expired: true});
  } else if (error instanceof EmailNotVerifiedError) {
    const {router} = pages();
    queryClient.setQueryData<Account | null>(
      CURRENT_ACCOUNT_KEY,
      (account) => account && {...account, isEmailVerified: false},
    );
    router.update({
      context: {...router.options.context, isAuthenticated: true, isEmailVerified: false},
    });
    void router.navigate({to: '/verify-email'});
  }
};

const isFinalError = (error: Error) =>
  isAuthError(error) ||
  error instanceof SessionChangedError ||
  (error instanceof HttpError && [400, 404, 429].includes(error.status));

const handleQueryError = (error: Error, query: Query<unknown, unknown, unknown, QueryKey>) => {
  if (
    error instanceof HttpError &&
    error.status === 401 &&
    isAccountQuery(query) &&
    query.state.data
  ) {
    if (!loadedThisPage(query.state.dataUpdatedAt) && !wasSavedSessionShown()) {
      if (isInDemo()) forgetTabVisit();
      else rememberPageShown();
      dropSavedData(queryClient);
      announceAccountChange(null, {expired: true});
    } else {
      if (loadedThisPage(query.state.dataUpdatedAt)) reportSessionExpired();
      signOut({expired: true});
    }
    return;
  }
  handleAuthError(error);
};

const handleQuerySuccess = (data: unknown, query: Query<unknown, unknown, unknown, QueryKey>) => {
  if (!isAccountQuery(query)) return;
  const account = data as Account;
  if (!account.isDemo) forgetDemo();
  const {router} = pages();
  if (router.options.context.isAuthenticated === false) {
    router.update({
      context: {
        ...router.options.context,
        isAuthenticated: true,
        isEmailVerified: account.isEmailVerified,
        isDemo: account.isDemo,
      },
    });
    void router.invalidate();
  }
  startAfreshForAnother(account);
};

// apps/web/docs/frontend-conventions.md, "Feedback: one message per event": an awaited rate-limited read gets the
// toast.
class WispQueryClient extends QueryClient {
  override async fetchQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam>,
  ): Promise<TData> {
    try {
      return await super.fetchQuery(options);
    } catch (error) {
      if (
        error instanceof HttpError &&
        error.status === 429 &&
        !error.toasted &&
        !options.meta?.background
      )
        reportRateLimit(error);
      throw error;
    }
  }
}

// apps/web/docs/frontend-conventions.md, "Query caches": a finished request is forgotten after one second.
const REQUEST_KEPT_MS = 1000;

const queryCache = new QueryCache({onError: handleQueryError, onSuccess: handleQuerySuccess});
trackRefreshes(queryCache);

export const queryClient = new WispQueryClient({
  queryCache,
  mutationCache: new MutationCache({
    onError: handleAuthError,
    onSettled: pageLanded,
    onSuccess: (_answer, _sent, _before, {meta}) => {
      if (meta?.savesChange) confirmSaved();
    },
  }),
  defaultOptions: {
    queries: {
      gcTime: OFFLINE_LIMIT_MS,
      retry: (failureCount, error) => !isFinalError(error) && failureCount < 3,
    },
    mutations: {networkMode: 'always', retry: false, gcTime: REQUEST_KEPT_MS},
  },
});
