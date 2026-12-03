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

import {
  CURRENT_ACCOUNT_KEY,
  PAGE_LOADED_AT,
  wasSavedSessionShown,
} from '@/hooks/use-current-account';
import {
  EmailNotVerifiedError,
  HttpError,
  SessionChangedError,
  SessionExpiredError,
  changeSession,
  isAuthError,
  isSignedOut,
  reportRateLimit,
} from '@/utils/api';
import {OFFLINE_MAX_AGE, dropSavedData, isAccountQuery} from '@/utils/offline-storage';

import {router} from './router';

/**
 * Replies to requests started before the switch are discarded, so they cannot restore the previous
 * account or sign out the next one.
 */
function changeAccount(account: Account | null) {
  changeSession(!!account);
  void queryClient.cancelQueries();
  dropSavedData(queryClient);
  if (account) queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account);
  router.update({
    context: {isAuthenticated: !!account, isEmailVerified: !!account?.isEmailVerified},
  });
}

export function signIn(account: Account) {
  changeAccount(account);
}

export function signOut() {
  changeAccount(null);
  void router.navigate({to: '/login'});
}

/**
 * Router redirects only take effect when thrown from route `beforeLoad`/loaders, so auth failures
 * surfaced by queries and mutations are turned into navigation here instead.
 */
const handleAuthError = (error: Error) => {
  if (error instanceof SessionExpiredError) {
    // A signed-out tab is already on its way to /login; signing out again would refetch the views it leaves.
    if (!isSignedOut()) signOut();
  } else if (error instanceof EmailNotVerifiedError) {
    queryClient.setQueryData<Account | null>(
      CURRENT_ACCOUNT_KEY,
      (account) => account && {...account, isEmailVerified: false},
    );
    router.update({context: {isAuthenticated: true, isEmailVerified: false}});
    void router.navigate({to: '/verify-email'});
  }
};

/**
 * Retrying cannot fix an auth error, nor a reply that belongs to a previous session. A rate limit
 * lasts longer than the retry delays, so retrying it only extends the limit.
 */
const isFinalError = (error: Error) =>
  isAuthError(error) ||
  error instanceof SessionChangedError ||
  (error instanceof HttpError && error.status === 429);

/**
 * A 401 from the signed-in check is how signed-out pages learn there is no session, so it must not
 * redirect. If this tab was showing a saved account, that account and its saved data are dropped,
 * and a tab that showed it signs out.
 */
const handleQueryError = (error: Error, query: Query<unknown, unknown, unknown, QueryKey>) => {
  if (
    error instanceof HttpError &&
    error.status === 401 &&
    isAccountQuery(query) &&
    query.state.data
  ) {
    // A saved account this page load never confirmed is not on screen yet, unless it was shown while
    // Wisp was unreachable; if not, the route decides.
    if (query.state.dataUpdatedAt < PAGE_LOADED_AT && !wasSavedSessionShown())
      dropSavedData(queryClient);
    else signOut();
    return;
  }
  handleAuthError(error);
};

/**
 * A page reports its own failed reads, so the api wrapper toasts a rate limit only for writes. A read an action
 * waits on (`fetchQuery`, and so `ensureQueryData`) has no screen to show its failure, so it is toasted here like a
 * write. A read nobody waits on, such as a prefetch or a check whose failure a screen shows later, passes
 * `meta: {background: true}`.
 */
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

export const queryClient = new WispQueryClient({
  queryCache: new QueryCache({onError: handleQueryError}),
  mutationCache: new MutationCache({onError: handleAuthError}),
  defaultOptions: {
    // Retrying an auth error would also delay the redirect until retries run out.
    queries: {
      gcTime: OFFLINE_MAX_AGE,
      retry: (failureCount, error) => !isFinalError(error) && failureCount < 3,
    },
    // Never queue a financial or account change for automatic replay after reconnect.
    mutations: {networkMode: 'always', retry: false},
  },
});
