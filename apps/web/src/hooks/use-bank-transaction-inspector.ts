import {hashKey} from '@tanstack/react-query';
import {type HistoryState, useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {canTakeFocusBack} from '@/utils/is-shown';
import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

declare module '@tanstack/react-router' {
  interface HistoryState {
    transactionOpenedAt?: number;
  }
}

export const OPENED_BY_ADDRESS = 0;

type Shown = {index: number; view: string};

export const besideList = (transactionId: string) => ({
  search: <Search extends object>(prev: Search) => ({...prev, transactionId}),
  state: (prev: HistoryState) => ({transactionOpenedAt: prev.transactionOpenedAt}),
  resetScroll: false,
});

const ROWS = 'main [data-testid^="bank-transaction-row-"]';

const listedIds = () =>
  [...document.querySelectorAll<HTMLElement>(ROWS)].map((row) => row.dataset.testid!);

const rowButton = (testId: string) =>
  document.querySelector<HTMLElement>(`main [data-testid="${CSS.escape(testId)}"] button`);

const viewOf = (search: Record<string, unknown>) =>
  hashKey([{...search, transactionId: undefined}]);

export function useBankTransactionInspector() {
  const navigate = useNavigate({from: '/transactions/'});
  const router = useRouter();
  const pendingCloseRef = useRef<(() => void) | null>(null);
  const transactionTriggerRef = useRef<HTMLElement | null>(null);
  const listedRef = useRef<{opened: string; order: string[]}>({opened: '', order: []});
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
        transactionOpenedAt:
          view === shownRef.current.view ? shownRef.current.index : OPENED_BY_ADDRESS,
      });
  }, [isOpen, index, view, router]);

  useEffect(() => () => pendingCloseRef.current?.(), []);

  const shownId = (location.search as {transactionId?: string}).transactionId;
  useEffect(() => {
    const main = document.querySelector('main');
    if (!shownId || !main) return;
    const opened = `bank-transaction-row-${shownId}`;
    const remember = () => {
      const listed = listedRef.current;
      if (listed.opened === opened && listed.order.includes(opened)) return;
      const order = listedIds();
      if (order.includes(opened)) listedRef.current = {opened, order};
    };
    remember();
    const observer = new MutationObserver(remember);
    observer.observe(main, {childList: true, subtree: true});
    return () => observer.disconnect();
  }, [shownId]);

  const detailsOpener = () => {
    const trigger = transactionTriggerRef.current;
    if (canTakeFocusBack(trigger)) return trigger;
    const row = shownId ? rowButton(`bank-transaction-row-${shownId}`) : null;
    if (row) return row;
    const {opened, order} = listedRef.current;
    const at = order.indexOf(opened);
    const nearest = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    for (const testId of nearest) {
      const row = rowButton(testId);
      if (row) return row;
    }
    return document.querySelector<HTMLElement>('main [data-details-fallback]');
  };

  const openTransaction = (selectedTransactionId: string, trigger: HTMLElement | null) => {
    const opened = `bank-transaction-row-${selectedTransactionId}`;
    if (trigger || !isOpen) {
      transactionTriggerRef.current = trigger ?? rowButton(opened);
      listedRef.current = {opened, order: listedIds()};
    }
    if (trigger) keepInPlace(trigger);
    const {state} = router.history.location;
    const opener = isOpen ? state.transactionOpenedAt : state.__TSR_index + 1;
    void navigate({
      replace: isOpen,
      resetScroll: false,
      search: (prev) => ({...prev, transactionId: selectedTransactionId}),
      state: {transactionOpenedAt: opener},
    });
  };

  const closeTransaction = (open: boolean, returnTo?: HTMLElement) => {
    if (open || pendingCloseRef.current) return;
    if (returnTo) transactionTriggerRef.current = returnTo;

    const trigger = detailsOpener();
    const {state} = router.history.location;
    keepRowInView(ROWS, trigger);
    const openedAt = state.transactionOpenedAt ?? OPENED_BY_ADDRESS;
    if (openedAt > OPENED_BY_ADDRESS) {
      const unsubscribe = router.subscribe('onResolved', () => {
        unsubscribe();
        pendingCloseRef.current = null;
        if (canTakeFocusBack(trigger)) trigger.focus();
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
      if (canTakeFocusBack(trigger)) trigger.focus({preventScroll: true});
    });
  };

  return {openTransaction, closeTransaction, detailsOpener};
}
