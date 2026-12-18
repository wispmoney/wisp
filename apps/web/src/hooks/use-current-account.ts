import {type QueryClient, useQuery} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const CURRENT_ACCOUNT_KEY = ['currentAccount'];

export const PAGE_LOADED_AT = Date.now();

let savedSessionShown = false;
export const markSavedSessionShown = () => {
  savedSessionShown = true;
};
export const wasSavedSessionShown = () => savedSessionShown;

export const currentAccountQuery = {
  queryKey: CURRENT_ACCOUNT_KEY,
  queryFn: async ({client, signal}: {client: QueryClient; signal: AbortSignal}) => {
    const account = await api.get<Account>('/accounts/me', {expectUnauthorized: true});
    const previous = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    signal.throwIfAborted();
    if (previous && previous.id !== account.id)
      client.removeQueries({predicate: ({queryKey}) => queryKey[0] !== CURRENT_ACCOUNT_KEY[0]});
    return account;
  },
  retry: false,
};

const BANK_SYNC_WHEN_UNREPORTED = true;

export const useBankSync = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.bankSyncEnabled ?? BANK_SYNC_WHEN_UNREPORTED;

export const useImportReminderStep = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.importReminderStep === true;

export const useTwoFactorEnabled = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.twoFactorEnabled === true;

export const useIsOperator = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.isOperator === true;

export const useCurrentAccount = ({skipFetch = false} = {}) => {
  // TanStack Query re-renders only for the fields read here; one that changes when a refetch merely starts would
  // push this stale account into the router context while a caller is about to navigate.
  const {data, isPending, error, refetch, dataUpdatedAt} = useQuery<Account, HttpError>({
    ...currentAccountQuery,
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
