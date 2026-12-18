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

const isFinalError = (error: Error) =>
  isAuthError(error) ||
  error instanceof SessionChangedError ||
  (error instanceof HttpError && error.status === 429);

const handleQueryError = (error: Error, query: Query<unknown, unknown, unknown, QueryKey>) => {
  if (
    error instanceof HttpError &&
    error.status === 401 &&
    isAccountQuery(query) &&
    query.state.data
  ) {
    if (query.state.dataUpdatedAt < PAGE_LOADED_AT && !wasSavedSessionShown())
      dropSavedData(queryClient);
    else signOut();
    return;
  }
  handleAuthError(error);
};

// docs/frontend-conventions.md, "Feedback: one message per event": rate-limited reads.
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
    queries: {
      gcTime: OFFLINE_MAX_AGE,
      retry: (failureCount, error) => !isFinalError(error) && failureCount < 3,
    },
    mutations: {networkMode: 'always', retry: false},
  },
});
