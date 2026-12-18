import {hashKey} from '@tanstack/react-query';
import {type HistoryState, useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

declare module '@tanstack/react-router' {
  interface HistoryState {
    transactionOpenedAt?: number;
  }
}

type Shown = {index: number; view: string};

export const besideList = (transactionId: string) => ({
  search: <Search extends object>(prev: Search) => ({...prev, transactionId}),
  state: (prev: HistoryState) => ({transactionOpenedAt: prev.transactionOpenedAt}),
  resetScroll: false,
});

const viewOf = (search: Record<string, unknown>) =>
  hashKey([{...search, transactionId: undefined}]);

export function useBankTransactionInspector() {
  const navigate = useNavigate({from: '/transactions/'});
  const router = useRouter();
  const pendingCloseRef = useRef<(() => void) | null>(null);
  const transactionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shownRef = useRef<Shown | null>(null);
  const location = useRouterState({select: (state) => state.location});
  const isOpen = Boolean((location.search as {transactionId?: string}).transactionId);
  const index = location.state.__TSR_index;
  const view = viewOf(location.search);
  useEffect(() => {
    if (!isOpen) {
      shownRef.current = null;
      return;
    }
    shownRef.current ??= {index, view};
    const {location: current} = router.history;
    if (current.state.transactionOpenedAt === undefined)
      router.history.replace(current.href, {
        ...current.state,
        transactionOpenedAt: view === shownRef.current.view ? shownRef.current.index : 0,
      });
  }, [isOpen, index, view, router]);

  useEffect(() => () => pendingCloseRef.current?.(), []);

  const openTransaction = (selectedTransactionId: string, trigger: HTMLButtonElement) => {
    transactionTriggerRef.current = trigger;
    keepInPlace(trigger);
    const {state} = router.history.location;
    const opener = isOpen ? state.transactionOpenedAt : state.__TSR_index + 1;
    void navigate({
      resetScroll: false,
      search: (prev) => ({...prev, transactionId: selectedTransactionId}),
      state: {transactionOpenedAt: opener},
    });
  };

  const closeTransaction = (open: boolean) => {
    if (open || pendingCloseRef.current) return;

    const trigger = transactionTriggerRef.current;
    transactionTriggerRef.current = null;
    const {state} = router.history.location;
    keepRowInView('main [data-testid^="bank-transaction-row-"]', trigger);
    const openedAt = state.transactionOpenedAt ?? 0;
    if (openedAt > 0) {
      const unsubscribe = router.subscribe('onResolved', () => {
        unsubscribe();
        pendingCloseRef.current = null;
        if (trigger?.isConnected) trigger.focus();
      });
      pendingCloseRef.current = unsubscribe;
      holdPageScroll();
      router.history.go(openedAt - 1 - state.__TSR_index);
      return;
    }

    void navigate({
      replace: true,
      resetScroll: false,
      search: (prev) => ({...prev, transactionId: undefined}),
    }).then(() => {
      if (trigger?.isConnected) trigger.focus({preventScroll: true});
    });
  };

  return {openTransaction, closeTransaction};
}
