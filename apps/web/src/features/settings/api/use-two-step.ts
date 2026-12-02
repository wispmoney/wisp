import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  Account,
  TwoStepDisableRequest,
  TwoStepEnableRequest,
  TwoStepEnabled,
  TwoStepSetup,
  TwoStepSetupRequest,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, INVALID_PASSWORD_MESSAGE, api} from '@/utils/api';

const useSetTwoStepEnabled = () => {
  const queryClient = useQueryClient();
  return (twoStepEnabled: boolean) =>
    queryClient.setQueryData<Account>(CURRENT_ACCOUNT_KEY, (account) =>
      account ? {...account, twoStepEnabled} : account,
    );
};

/** A new secret for the authenticator app, after the password; two-step login stays off until `useEnableTwoStep`. */
export const useStartTwoStepSetup = () =>
  useMutation<TwoStepSetup, HttpError, TwoStepSetupRequest>({
    mutationFn: (dto) =>
      api.post<TwoStepSetup>('/auth/two-step/setup', dto, {
        expectUnauthorized: INVALID_PASSWORD_MESSAGE,
      }),
  });

export const useEnableTwoStep = () => {
  const setTwoStepEnabled = useSetTwoStepEnabled();
  return useMutation<TwoStepEnabled, HttpError, TwoStepEnableRequest>({
    mutationFn: (dto) => api.post<TwoStepEnabled>('/auth/two-step/enable', dto),
    onSuccess: () => setTwoStepEnabled(true),
  });
};

export const useDisableTwoStep = () => {
  const setTwoStepEnabled = useSetTwoStepEnabled();
  return useMutation<void, HttpError, TwoStepDisableRequest>({
    mutationFn: async (dto) => {
      await api.post('/auth/two-step/disable', dto, {expectUnauthorized: INVALID_PASSWORD_MESSAGE});
    },
    onSuccess: () => {
      setTwoStepEnabled(false);
      toast.success('Two-step login turned off.');
    },
  });
};
