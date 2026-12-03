import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  Account,
  TwoFactorDisableRequest,
  TwoFactorEnableRequest,
  TwoFactorEnabled,
  TwoFactorSetup,
  TwoFactorSetupRequest,
} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, INVALID_PASSWORD_MESSAGE, api} from '@/utils/api';

const useSetTwoFactorEnabled = () => {
  const queryClient = useQueryClient();
  return (twoFactorEnabled: boolean) =>
    queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
      account ? {...account, twoFactorEnabled} : account,
    );
};

/** A new secret for the authenticator app, after the password; two-factor authentication stays off until `useEnableTwoFactor`. */
export const useStartTwoFactorSetup = () =>
  useMutation<TwoFactorSetup, HttpError, TwoFactorSetupRequest>({
    mutationFn: (dto) =>
      api.post<TwoFactorSetup>('/auth/two-factor/setup', dto, {
        expectUnauthorized: INVALID_PASSWORD_MESSAGE,
      }),
  });

export const useEnableTwoFactor = () => {
  const setTwoFactorEnabled = useSetTwoFactorEnabled();
  return useMutation<TwoFactorEnabled, HttpError, TwoFactorEnableRequest>({
    mutationFn: (dto) => api.post<TwoFactorEnabled>('/auth/two-factor/enable', dto),
    onSuccess: () => setTwoFactorEnabled(true),
  });
};

export const useDisableTwoFactor = () => {
  const setTwoFactorEnabled = useSetTwoFactorEnabled();
  return useMutation<void, HttpError, TwoFactorDisableRequest>({
    mutationFn: async (dto) => {
      await api.post('/auth/two-factor/disable', dto, {
        expectUnauthorized: INVALID_PASSWORD_MESSAGE,
      });
    },
    onSuccess: () => setTwoFactorEnabled(false),
  });
};
