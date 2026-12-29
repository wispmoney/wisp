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
import {HttpError, api, errorCode} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {handOverOutsideCache} from './hand-over-outside-cache';

export const isAlreadyOn = (error: unknown) =>
  errorCode(error, ['two_factor_already_on']) !== undefined;

const useStoreTwoFactor = (twoFactorEnabled: boolean) => {
  const queryClient = useQueryClient();
  return useWritesTo([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: () =>
      queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
        account ? {...account, twoFactorEnabled} : account,
      ),
    readsAgainOn: isAlreadyOn,
  });
};

export const useStartTwoFactorSetup = (onStarted: (setup: TwoFactorSetup) => void) => {
  const {onError} = useWritesTo([{queryKey: CURRENT_ACCOUNT_KEY}], {readsAgainOn: isAlreadyOn});
  return useMutation<void, HttpError, TwoFactorSetupRequest>({
    onError: (error) => onError(error),
    mutationFn: handOverOutsideCache(
      (dto: TwoFactorSetupRequest) =>
        api.post<TwoFactorSetup>('/auth/two-factor/setup', dto, {
          expectUnauthorized: INVALID_PASSWORD_CODE,
          failsInPlace: true,
        }),
      onStarted,
    ),
  });
};

export const useEnableTwoFactor = (onEnabled: (backupCodes: string[]) => void) => {
  const writes = useStoreTwoFactor(true);
  return useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: handOverOutsideCache(
      (dto: TwoFactorEnableRequest) =>
        api.post<TwoFactorEnabled>('/auth/two-factor/enable', dto, {failsInPlace: true}),
      ({backupCodes}) => onEnabled(backupCodes),
    ),
  });
};

export const useDisableTwoFactor = () => {
  const writes = useStoreTwoFactor(false);
  return useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: async (dto: TwoFactorDisableRequest) => {
      await api.post('/auth/two-factor/disable', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
  });
};
