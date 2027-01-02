import {onlineManager, useQueryClient} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';
import {useEffect} from 'react';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {anySignal} from '@/utils/any-signal';
import {getSessionSignal} from '@/utils/api';
import {isAccountQuery} from '@/utils/offline-storage';
import {loadedThisPage} from '@/utils/saved-data';

import {
  isFileConnection,
  isInRateLimitCooldown,
  isReauthorizationRequired,
  isSyncInProgress,
} from '../utils/bank-sync-status';
import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {DELETE_BANK_CONNECTION_KEY} from './running-bank-removal';
import {bankConnectionsQueryOptions, hasSyncAdvanced} from './use-get-all-bank-connections';
import {useRefreshBankConnection} from './use-refresh-bank-connection';

export function useAppOpenBankRefresh() {
  const queryClient = useQueryClient();
  const {refreshBankConnection} = useRefreshBankConnection();
  useEffect(() => {
    let visible = document.visibilityState === 'visible';
    let openingPending = visible && onlineManager.isOnline();
    let inFlight = false;
    let disposed = false;
    let controller: AbortController | undefined;
    let activeAccountId: string | undefined;
    let previousAccountId = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.id;
    const liveAccount = () => {
      const state = queryClient.getQueryState<Account | null>(CURRENT_ACCOUNT_KEY);
      return state?.data?.isEmailVerified && !state.error && loadedThisPage(state.dataUpdatedAt)
        ? state.data
        : undefined;
    };
    const rereadAfterRun = async (synced: boolean) => {
      const queryKey = bankConnectionsQueryOptions.queryKey;
      const before = queryClient.getQueryData(queryKey);
      await queryClient.invalidateQueries({queryKey, exact: true});
      if (synced && !hasSyncAdvanced(before, queryClient.getQueryData(queryKey)))
        await invalidateBankDerivedData(queryClient);
    };
    const refresh = async () => {
      const account = liveAccount();
      if (
        disposed ||
        !openingPending ||
        !visible ||
        !onlineManager.isOnline() ||
        !account ||
        inFlight
      )
        return;
      openingPending = false;
      inFlight = true;
      activeAccountId = account.id;
      const run = new AbortController();
      const signal = anySignal([run.signal, getSessionSignal()]);
      controller = run;
      let settled = false;
      let synced = false;
      try {
        const connections = await queryClient.fetchQuery({
          ...bankConnectionsQueryOptions,
          meta: {background: true},
        });
        for (const {id} of connections) {
          if (
            signal.aborted ||
            !visible ||
            !onlineManager.isOnline() ||
            liveAccount()?.id !== account.id
          )
            return;
          const current = await queryClient.fetchQuery({
            ...bankConnectionsQueryOptions,
            staleTime: Infinity,
            meta: {background: true},
          });
          const connection = current.find((connection) => connection.id === id);
          if (
            !connection ||
            isFileConnection(connection) ||
            connection.status !== 'AUTHORIZED' ||
            isReauthorizationRequired(connection, Date.now()) ||
            isSyncInProgress(connection) ||
            isInRateLimitCooldown(connection, Date.now())
          )
            continue;
          if (
            queryClient.isMutating({
              mutationKey: DELETE_BANK_CONNECTION_KEY,
              predicate: ({state}) =>
                (state.variables as {connectionId?: string} | undefined)?.connectionId ===
                connection.id,
            })
          )
            continue;
          const result = await refreshBankConnection({connectionId: connection.id, signal}).catch(
            () => null,
          );
          if (signal.aborted) continue;
          settled = true;
          if (result) synced = true;
        }
      } finally {
        if (settled && liveAccount()?.id === account.id)
          void rereadAfterRun(synced).catch(() => undefined);
        inFlight = false;
        activeAccountId = undefined;
        if (controller === run) controller = undefined;
        void refresh().catch(() => undefined);
      }
    };
    const onVisibility = () => {
      const nextVisible = document.visibilityState === 'visible';
      if (nextVisible === visible) return;
      visible = nextVisible;
      openingPending = visible && onlineManager.isOnline();
      if (!visible) controller?.abort();
      else void refresh().catch(() => undefined);
    };
    const unsubscribeAccount = queryClient.getQueryCache().subscribe(({query}) => {
      if (!isAccountQuery(query)) return;
      const accountId = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.id;
      if (accountId !== previousAccountId) {
        previousAccountId = accountId;
        openingPending = visible && onlineManager.isOnline();
      }
      if (activeAccountId && liveAccount()?.id !== activeAccountId) controller?.abort();
      void refresh().catch(() => undefined);
    });
    const unsubscribeOnline = onlineManager.subscribe((online) => {
      if (!online) {
        openingPending = false;
        controller?.abort();
      }
    });
    window.addEventListener('visibilitychange', onVisibility);
    void refresh().catch(() => undefined);
    return () => {
      disposed = true;
      controller?.abort();
      unsubscribeAccount();
      unsubscribeOnline();
      window.removeEventListener('visibilitychange', onVisibility);
    };
  }, [queryClient, refreshBankConnection]);
}
