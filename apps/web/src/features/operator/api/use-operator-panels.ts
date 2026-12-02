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

import {OPERATOR_STATS_QUERY_KEY} from './use-operator-stats';

const SETTINGS_KEY = ['operatorSettings'];
const CHANGES_KEY = ['operatorChanges'];

const operatorQuery = <T>(path: string) => ({
  queryKey: ['operator', path],
  queryFn: () => api.get<T>(path),
});

export const useOperatorAiSpend = () =>
  useQuery<OperatorAiSpend, HttpError>(operatorQuery('/operator/ai-spend'));

export const useOperatorBanks = () =>
  useQuery<OperatorBanks, HttpError>(operatorQuery('/operator/banks'));

export const useOperatorWebVitals = () =>
  useQuery<OperatorWebVitals, HttpError>(operatorQuery('/operator/web-vitals'));

export const useOperatorSettings = () =>
  useQuery<OperatorControlSettings, HttpError>({
    queryKey: SETTINGS_KEY,
    queryFn: () => api.get<OperatorControlSettings>('/operator/settings'),
  });

export const useOperatorChanges = () =>
  useQuery<OperatorChanges, HttpError>({
    queryKey: CHANGES_KEY,
    queryFn: () => api.get<OperatorChanges>('/operator/changes'),
  });

/** Saves one or both settings; the banner query refetches so Help and Settings show the new text. */
export function useUpdateOperatorSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: OperatorControlSettingsUpdate) =>
      api.patch<OperatorControlSettings>('/operator/settings', update),
    onSuccess: (settings) => {
      queryClient.setQueryData(SETTINGS_KEY, settings);
      void queryClient.invalidateQueries({queryKey: CHANGES_KEY});
      void queryClient.invalidateQueries({queryKey: SUPPORT_BANNER_QUERY_KEY});
    },
  });
}

/** Marks the account with an email as not counted, or counted again; the counts refetch. */
export function useSetNotCounted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: NotCountedRequest) =>
      api.put<NotCountedResult>('/operator/not-counted', request),
    onSuccess: ({matched}) => {
      if (!matched) return;
      void queryClient.invalidateQueries({queryKey: CHANGES_KEY});
      void queryClient.invalidateQueries({queryKey: OPERATOR_STATS_QUERY_KEY});
      void queryClient.invalidateQueries({queryKey: ['operator', '/operator/banks']});
    },
  });
}
