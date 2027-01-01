import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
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
import {api, errorCode} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {handOverOutsideCache} from './hand-over-outside-cache';

export const isAlreadyOn = (error: unknown) =>
  errorCode(error, ['two_factor_already_on']) !== undefined;

const storeTwoFactor = (queryClient: QueryClient, twoFactorEnabled: boolean) =>
  queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
    account ? {...account, twoFactorEnabled} : account,
  );

const useStoreTwoFactor = (twoFactorEnabled: boolean) => {
  const queryClient = useQueryClient();
  return useWritesTo([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: () => storeTwoFactor(queryClient, twoFactorEnabled),
  });
};

const useStoreAlreadyOn = () => {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.cancelQueries({queryKey: CURRENT_ACCOUNT_KEY});
    storeTwoFactor(queryClient, true);
    void queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
  };
};

export const useStartTwoFactorSetup = (onStarted: (setup: TwoFactorSetup) => void) => {
  const {onError} = useWritesTo([{queryKey: CURRENT_ACCOUNT_KEY}]);
  const storeAlreadyOn = useStoreAlreadyOn();
  return useMutation<void, HttpError, TwoFactorSetupRequest>({
    onError: (error) => (isAlreadyOn(error) ? storeAlreadyOn() : onError(error)),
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
  const storeAlreadyOn = useStoreAlreadyOn();
  return useMutation({
    ...writes,
    onError: (error, sent: TwoFactorEnableRequest, before) =>
      isAlreadyOn(error) ? storeAlreadyOn() : writes.onError(error, sent, before),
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
