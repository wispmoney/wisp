import {type QueryClient, useQuery} from '@tanstack/react-query';
import {
  type Account,
  type AccountUpdateRequest,
  type ChangeRoute,
  demoMayDo,
  demoMaySave,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';
import {loadedThisPage} from '@/utils/saved-data';
import {reportSessionEnd} from '@/utils/session-end';

export const CURRENT_ACCOUNT_KEY = ['currentAccount'];

let savedSessionShown = false;
export const markSavedSessionShown = () => {
  savedSessionShown = true;
};
export const wasSavedSessionShown = () => savedSessionShown;

export function endPreviousSession(client: QueryClient, next: Account | null) {
  const previous = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  const hasEnded = !!previous && previous.id !== next?.id;
  if (hasEnded) {
    notice.endSession();
    reportSessionEnd();
  }
  return hasEnded;
}

export const currentAccountQuery = {
  queryKey: CURRENT_ACCOUNT_KEY,
  queryFn: async ({client, signal}: {client: QueryClient; signal: AbortSignal}) => {
    const account = await api.get<Account>('/accounts/me', {
      expectUnauthorized: true,
      neededByWholeApp: true,
    });
    signal.throwIfAborted();
    if (endPreviousSession(client, account))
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

export const isInSetup = (account: Account | null | undefined) => account?.setupDoneAt === null;

export const useIsInSetup = () => isInSetup(useCurrentAccount({skipFetch: true}).currentAccount);

export const useStatementBankId = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.statementBankId ?? null;

export const useTwoFactorEnabled = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.twoFactorEnabled === true;

export const useIsDemo = () => useCurrentAccount({skipFetch: true}).currentAccount?.isDemo === true;

export const useLockedInDemo = (change: ChangeRoute, settings: AccountUpdateRequest = {}) =>
  useIsDemo() && !(demoMayDo(change) && demoMaySave(settings));

export const useIsOperator = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.isOperator === true;

export const useAccountCurrency = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.baseCurrency;

export const useCurrentAccountId = () => useCurrentAccount({skipFetch: true}).currentAccount?.id;

export const useCurrentAccount = ({skipFetch = false} = {}) => {
  // apps/web/docs/frontend-conventions.md, "Query caches": read no field that changes when a refetch merely starts.
  const {data, isPending, error, refetch, dataUpdatedAt} = useQuery<Account, HttpError>({
    ...currentAccountQuery,
    enabled: !skipFetch,
    refetchOnMount: ({state}) => !loadedThisPage(state.dataUpdatedAt),
    retryOnMount: false,
    refetchOnWindowFocus: 'always',
  });

  const isAuthenticated = !!data && error?.status !== 401;
  const isUnavailable = !data && !!error && error.status !== 401;
  const isEmailVerified = isAuthenticated && data?.isEmailVerified;
  const isSavedSessionUnconfirmed = !!data && !loadedThisPage(dataUpdatedAt) && !error;
  const isConfirmed = !!data && loadedThisPage(dataUpdatedAt) && !error;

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
