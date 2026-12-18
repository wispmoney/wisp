import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  type Account,
  INVALID_PASSWORD_CODE,
  type TwoFactorDisableRequest,
  type TwoFactorEnableRequest,
  type TwoFactorEnabled,
  type TwoFactorSetup,
  type TwoFactorSetupRequest,
} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';

const useSetTwoFactorEnabled = () => {
  const queryClient = useQueryClient();
  return (twoFactorEnabled: boolean) =>
    queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
      account ? {...account, twoFactorEnabled} : account,
    );
};

/** A new secret for the authenticator app, after the password; two-factor authentication stays off until `useEnableTwoFactor`. */
export const useStartTwoFactorSetup = (onStarted: (setup: TwoFactorSetup) => void) =>
  useMutation<void, HttpError, TwoFactorSetupRequest>({
    mutationFn: async (dto) => {
      const setup = await api.post<TwoFactorSetup>('/auth/two-factor/setup', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
      });
      // Only the open form owns the secret and the backup codes. Never return them into the mutation cache.
      onStarted(setup);
    },
  });

export const useEnableTwoFactor = (onEnabled: (backupCodes: string[]) => void) => {
  const setTwoFactorEnabled = useSetTwoFactorEnabled();
  return useMutation<void, HttpError, TwoFactorEnableRequest>({
    mutationFn: async (dto) => {
      const {backupCodes} = await api.post<TwoFactorEnabled>('/auth/two-factor/enable', dto);
      onEnabled(backupCodes);
    },
    onSuccess: () => setTwoFactorEnabled(true),
  });
};

export const useDisableTwoFactor = () => {
  const setTwoFactorEnabled = useSetTwoFactorEnabled();
  return useMutation<void, HttpError, TwoFactorDisableRequest>({
    mutationFn: async (dto) => {
      await api.post('/auth/two-factor/disable', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
      });
    },
    onSuccess: () => setTwoFactorEnabled(false),
  });
};
