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

import {handOverOutsideCache} from './hand-over-outside-cache';

const useSetTwoFactorEnabled = () => {
  const queryClient = useQueryClient();
  return (twoFactorEnabled: boolean) =>
    queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
      account ? {...account, twoFactorEnabled} : account,
    );
};

export const useStartTwoFactorSetup = (onStarted: (setup: TwoFactorSetup) => void) =>
  useMutation<void, HttpError, TwoFactorSetupRequest>({
    mutationFn: handOverOutsideCache(
      (dto: TwoFactorSetupRequest) =>
        api.post<TwoFactorSetup>('/auth/two-factor/setup', dto, {
          expectUnauthorized: INVALID_PASSWORD_CODE,
          failsInPlace: true,
        }),
      onStarted,
    ),
  });

export const useEnableTwoFactor = (onEnabled: (backupCodes: string[]) => void) => {
  const setTwoFactorEnabled = useSetTwoFactorEnabled();
  return useMutation<void, HttpError, TwoFactorEnableRequest>({
    mutationFn: handOverOutsideCache(
      (dto: TwoFactorEnableRequest) =>
        api.post<TwoFactorEnabled>('/auth/two-factor/enable', dto, {failsInPlace: true}),
      ({backupCodes}) => onEnabled(backupCodes),
    ),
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
