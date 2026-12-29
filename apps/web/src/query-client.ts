import {
  type DefaultError,
  type FetchQueryOptions,
  MutationCache,
  type Query,
  QueryCache,
  QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY, wasSavedSessionShown} from '@/hooks/use-current-account';
import {
  EmailNotVerifiedError,
  HttpError,
  SessionChangedError,
  SessionExpiredError,
  announceAccountChange,
  changeSession,
  isAuthError,
  isSignedOut,
  reportRateLimit,
  reportSessionExpired,
} from '@/utils/api';
import {forgetConnectingBank} from '@/utils/connecting-bank';
import {trackRefreshes} from '@/utils/last-refresh';
import {dropSavedData, isAccountQuery} from '@/utils/offline-storage';
import {forgetPagesBefore} from '@/utils/page-before';
import {forgetReturnPage, isReturning, keepPageForLogin, keepTabAccount} from '@/utils/return-page';
import {OFFLINE_LIMIT_MS, loadedThisPage} from '@/utils/saved-data';
import {confirmSaved} from '@/utils/vibration';

import {router, shownAddress} from './router';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {savesChange?: boolean};
  }
}

const noteTabAccount = (account: Account) =>
  keepTabAccount(account.isEmailVerified ? account.id : null);

function changeAccount(account: Account | null) {
  changeSession(!!account);
  void queryClient.cancelQueries();
  dropSavedData(queryClient, account);
  if (account) queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account);
  router.update({
    context: {
      ...router.options.context,
      isAuthenticated: !!account,
      isEmailVerified: !!account?.isEmailVerified,
    },
  });
}

function rememberPageShown() {
  const account = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  if (account) noteTabAccount(account);
  keepPageForLogin({href: shownAddress()});
}

export function signIn(account: Account) {
  if (!isReturning(account.id)) forgetPagesBefore();
  forgetReturnPage();
  noteTabAccount(account);
  changeAccount(account);
  announceAccountChange(account.id);
}

export function signOutHere({expired = false} = {}) {
  if (expired) rememberPageShown();
  else {
    forgetReturnPage();
    forgetPagesBefore();
    forgetConnectingBank();
  }
  changeAccount(null);
  void router.navigate({to: '/login', replace: expired});
}

export function signOut({expired = false} = {}) {
  signOutHere({expired});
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
      rememberPageShown();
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
  noteTabAccount(account);
  if (router.options.context.isAuthenticated !== false) return;
  router.update({
    context: {
      ...router.options.context,
      isAuthenticated: true,
      isEmailVerified: account.isEmailVerified,
    },
  });
  void router.invalidate();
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
