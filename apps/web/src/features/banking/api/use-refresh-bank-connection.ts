import {useMutation, useMutationState} from '@tanstack/react-query';

import {api} from '@/utils/api';

import type {BankSyncRun} from '../types/bank-sync-run';

const BANK_REFRESH_KEY = ['bank-refresh'];
type RefreshRequest = {connectionId: string; signal?: AbortSignal};

export function useBankConnectionRefreshState(connectionId: string) {
  const states = useMutationState({
    filters: {
      mutationKey: BANK_REFRESH_KEY,
      predicate: ({state}) =>
        (state.variables as RefreshRequest | undefined)?.connectionId === connectionId,
    },
    select: (mutation) => mutation.state,
  });
  const state = states.slice(-1)[0];
  const cancelled = (state?.variables as RefreshRequest | undefined)?.signal?.aborted;
  return {isPending: !cancelled && state?.status === 'pending'};
}

export function useRefreshBankConnection() {
  const {mutateAsync, ...state} = useMutation({
    mutationKey: BANK_REFRESH_KEY,
    mutationFn: ({connectionId, signal}: RefreshRequest) =>
      api.post<BankSyncRun | null>(`/bank-connections/${connectionId}/refresh`, undefined, {
        signal,
        startsByItself: true,
      }),
  });

  return {refreshBankConnection: mutateAsync, ...state};
}
