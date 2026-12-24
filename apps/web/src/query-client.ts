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

import {notice} from '@/components/core/notice';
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
import {dropSavedData, isAccountQuery} from '@/utils/offline-storage';
import {OFFLINE_LIMIT_MS, loadedThisPage} from '@/utils/saved-data';

import {router} from './router';

function changeAccount(account: Account | null) {
  const previous = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  if (previous && previous.id !== account?.id) notice.endSession();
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
  announceAccountChange(account.id);
}

export function signOutHere() {
  changeAccount(null);
  void router.navigate({to: '/login'});
}

export function signOut() {
  signOutHere();
  announceAccountChange(null);
}

export function endExpiredSession() {
  if (isSignedOut()) return;
  reportSessionExpired();
  signOut();
}

// TanStack Router: a thrown redirect takes effect only from a route's beforeLoad or loader.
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
  (error instanceof HttpError && [404, 429].includes(error.status));

const handleQueryError = (error: Error, query: Query<unknown, unknown, unknown, QueryKey>) => {
  if (
    error instanceof HttpError &&
    error.status === 401 &&
    isAccountQuery(query) &&
    query.state.data
  ) {
    if (!loadedThisPage(query.state.dataUpdatedAt) && !wasSavedSessionShown()) {
      dropSavedData(queryClient);
      announceAccountChange(null);
    } else signOut();
    return;
  }
  handleAuthError(error);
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

export const queryClient = new WispQueryClient({
  queryCache: new QueryCache({onError: handleQueryError}),
  mutationCache: new MutationCache({onError: handleAuthError}),
  defaultOptions: {
    queries: {
      gcTime: OFFLINE_LIMIT_MS,
      retry: (failureCount, error) => !isFinalError(error) && failureCount < 3,
    },
    mutations: {networkMode: 'always', retry: false},
  },
});
