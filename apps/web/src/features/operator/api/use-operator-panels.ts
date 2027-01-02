import {
  type QueryClient,
  type QueryKey,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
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
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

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

const SETTINGS = operatorQueryKey('/operator/settings');
const CHANGES = operatorQueryKey('/operator/changes');

// TanStack Query: a first read that is still pending is not started again by an invalidation.
const readAgain = (queryClient: QueryClient, ...keys: QueryKey[]) =>
  Promise.all(
    keys.map(async (queryKey) => {
      await queryClient.cancelQueries({queryKey});
      await queryClient.invalidateQueries({queryKey});
    }),
  );

export function useUpdateOperatorSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: {id: 'operator-settings'},
    meta: {savesChange: true},
    mutationFn: (update: OperatorControlSettingsUpdate) =>
      api.patch<OperatorControlSettings>('/operator/settings', update),
    onSuccess: async (settings) => {
      await queryClient.cancelQueries({queryKey: SETTINGS});
      queryClient.setQueryData(SETTINGS, settings);
      void readAgain(queryClient, CHANGES, SUPPORT_BANNER_QUERY_KEY);
    },
    onError: () => void readAgain(queryClient, SETTINGS, CHANGES),
  });
}

export function useSetNotCounted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: NotCountedRequest) =>
      api.put<NotCountedResult>('/operator/not-counted', request),
    onSuccess: ({matched}) => {
      if (!matched) return;
      const paths = ['/operator/stats', '/operator/banks'];
      void readAgain(queryClient, CHANGES, ...paths.map(operatorQueryKey));
    },
  });
}
