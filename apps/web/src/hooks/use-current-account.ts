import {type QueryClient, useQuery} from '@tanstack/react-query';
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
  queryFn: async ({client, signal}: {client: QueryClient; signal: AbortSignal}) => {
    const account = await api.get<Account>('/accounts/me', {expectUnauthorized: true});
    // Saved data is keyed without the account, so data saved for another account must go before
    // this one is shown. The saved copy in storage is left to be overwritten: another tab may be
    // showing the right account, and clearing storage signs such tabs out.
    const previous = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    // A cancelled check's account is discarded, so it must not clear the data of the check that replaced it.
    signal.throwIfAborted();
    if (previous && previous.id !== account.id)
      client.removeQueries({predicate: ({queryKey}) => queryKey[0] !== CURRENT_ACCOUNT_KEY[0]});
    return account;
  },
  retry: false,
};

/**
 * Whether the signed-in account may connect and sync banks. Without bank sync the app offers file import only and
 * shows the account's remaining banks as plain accounts. An account saved before the API reported it keeps bank sync,
 * as every account made then has it.
 */
export const useBankSync = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.bankSyncEnabled !== false;

/** Whether Getting started has the import reminder step; accounts made before it existed finished setup without it. */
export const useImportReminderStep = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.importReminderStep === true;

/** Whether login, and the re-ask before risky actions, take a two-factor code after the password. */
export const useTwoFactorEnabled = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.twoFactorEnabled === true;

/** Whether this account may open the stats page. */
export const useIsOperator = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.isOperator === true;

export const useCurrentAccount = ({skipFetch = false} = {}) => {
  // Read only fields that change with the result: a re-render when a refetch merely starts would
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
