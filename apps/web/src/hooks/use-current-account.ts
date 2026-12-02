import {useQuery} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const CURRENT_ACCOUNT_KEY = ['currentAccount'];

/** An account saved before this page load only decides routing once Wisp confirms it or is unreachable. */
export const PAGE_LOADED_AT = Date.now();

let savedSessionShown = false;
export const markSavedSessionShown = () => {
  savedSessionShown = true;
};
/** Once shown, the saved account stays on screen while Wisp confirms it after reconnecting. */
export const wasSavedSessionShown = () => savedSessionShown;

export const currentAccountQuery = {
  queryKey: CURRENT_ACCOUNT_KEY,
  queryFn: async () => await api.get<Account>('/accounts/me', {expectUnauthorized: true}),
  retry: false,
};

export const useCurrentAccount = ({
  skipFetch = false,
  onAccountChange,
}: {skipFetch?: boolean; onAccountChange?: (account: Account) => void} = {}) => {
  // Read only fields that change with the result: a re-render when a refetch merely starts would
  // push this stale account into the router context while a caller is about to navigate.
  const {data, isPending, error, refetch, dataUpdatedAt} = useQuery<Account, HttpError>({
    ...currentAccountQuery,
    queryFn: async ({client, signal}) => {
      const account = await currentAccountQuery.queryFn();
      const previous = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
      // Drop the previous account's data before the query publishes a new account to persistence.
      if (!signal.aborted && previous && previous.id !== account.id) onAccountChange?.(account);
      return account;
    },
    enabled: !skipFetch,
    refetchOnWindowFocus: false,
  });

  const isAuthenticated = !!data && error?.status !== 401;
  const isUnavailable = !data && !!error && error.status !== 401;
  const isEmailVerified = isAuthenticated && data?.isEmailVerified;
  const isSavedSessionUnconfirmed = !!data && dataUpdatedAt < PAGE_LOADED_AT && !error;
  const isConfirmed = !!data && dataUpdatedAt >= PAGE_LOADED_AT && !error;

  return {
    currentAccount: data,
    isPending,
    isAuthenticated,
    isEmailVerified,
    isUnavailable,
    error,
    isSavedSessionUnconfirmed,
    isConfirmed,
    refetch,
  };
};
