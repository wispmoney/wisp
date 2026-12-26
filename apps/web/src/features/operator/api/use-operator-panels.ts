import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  NotCountedRequest,
  NotCountedResult,
  OperatorAiSpend,
  OperatorBanks,
  OperatorChanges,
  OperatorControlSettings,
  OperatorControlSettingsUpdate,
  OperatorWebVitals,
} from '@wisp/contracts';

import {SUPPORT_BANNER_QUERY_KEY} from '@/features/support/api/use-support-banner';
import {HttpError, api} from '@/utils/api';

import {operatorQuery, operatorQueryKey} from './use-operator-stats';

export const useOperatorAiSpend = () =>
  useQuery<OperatorAiSpend, HttpError>(operatorQuery('/operator/ai-spend'));

export const useOperatorBanks = () =>
  useQuery<OperatorBanks, HttpError>(operatorQuery('/operator/banks'));

export const useOperatorWebVitals = () =>
  useQuery<OperatorWebVitals, HttpError>(operatorQuery('/operator/web-vitals'));

export const useOperatorSettings = () =>
  useQuery<OperatorControlSettings, HttpError>(operatorQuery('/operator/settings'));

export const useOperatorChanges = () =>
  useQuery<OperatorChanges, HttpError>(operatorQuery('/operator/changes'));

export function useUpdateOperatorSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: OperatorControlSettingsUpdate) =>
      api.patch<OperatorControlSettings>('/operator/settings', update),
    onMutate: () => queryClient.cancelQueries({queryKey: operatorQueryKey('/operator/settings')}),
    onSuccess: (settings) => {
      queryClient.setQueryData(operatorQueryKey('/operator/settings'), settings);
      void queryClient.invalidateQueries({queryKey: operatorQueryKey('/operator/changes')});
      void queryClient.invalidateQueries({queryKey: SUPPORT_BANNER_QUERY_KEY});
    },
    onError: () => {
      void queryClient.invalidateQueries({queryKey: operatorQueryKey('/operator/settings')});
      void queryClient.invalidateQueries({queryKey: operatorQueryKey('/operator/changes')});
    },
  });
}

export function useSetNotCounted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: NotCountedRequest) =>
      api.put<NotCountedResult>('/operator/not-counted', request),
    onSuccess: ({matched}) => {
      if (!matched) return;
      for (const path of ['/operator/changes', '/operator/stats', '/operator/banks']) {
        void queryClient.invalidateQueries({queryKey: operatorQueryKey(path)});
      }
    },
  });
}
