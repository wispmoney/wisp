import {hashKey} from '@tanstack/react-query';
import {useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useLayoutEffect, useRef} from 'react';

import {canTakeFocusBack} from '@/utils/is-shown';
import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';
import {returnFocusTo} from '@/utils/return-focus';

import {useChangePage} from './use-change-page';
import {useHistoryStepBack} from './use-history-step-back';
import {useListedRow} from './use-listed-row';

declare module '@tanstack/react-router' {
  interface HistoryState {
    transactionOpenedAt?: number;
  }
}

export const OPENED_BY_ADDRESS = 0;

type Shown = {index: number; view: string};

const ROWS = 'main [data-testid^="bank-transaction-row-"]';

const rowOf = (transactionId: string) => `bank-transaction-row-${transactionId}`;

const viewOf = (search: Record<string, unknown>) =>
  hashKey([{...search, transactionId: undefined}]);

export function useBankTransactionInspector() {
  const changePage = useChangePage<'/transactions/'>();
  const router = useRouter();
  const {isSteppingBack, stepBackBefore} = useHistoryStepBack();
  const transactionTriggerRef = useRef<HTMLElement | null>(null);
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

  const shownId = (location.search as {transactionId?: string}).transactionId;
  const shownRow = shownId && rowOf(shownId);
  const lastRow = useRef(shownRow);
  useLayoutEffect(() => {
    if (shownRow) lastRow.current = shownRow;
  }, [shownRow]);
  const {remember, rowOrNearest, buttonOf} = useListedRow(ROWS, shownRow);
  const detailsOpener = () => {
    const trigger = transactionTriggerRef.current;
    return canTakeFocusBack(trigger) ? trigger : rowOrNearest(lastRow.current);
  };

  const openTransaction = (selectedTransactionId: string, trigger: HTMLElement | null) => {
    const opened = rowOf(selectedTransactionId);
    if (trigger || !isOpen) {
      transactionTriggerRef.current = trigger ?? buttonOf(opened);
      remember(opened);
    }
    if (trigger) keepInPlace(trigger);
    const {state} = router.history.location;
    const opener = isOpen ? state.transactionOpenedAt : state.__TSR_index + 1;
    void changePage({
      replace: isOpen,
      resetScroll: false,
      search: (prev) => ({...prev, transactionId: selectedTransactionId}),
      state: {transactionOpenedAt: opener},
    });
  };

  const closeTransaction = (open: boolean, returnTo?: HTMLElement) => {
    if (open || isSteppingBack()) return;
    if (returnTo) transactionTriggerRef.current = returnTo;

    const trigger = detailsOpener();
    const {state} = router.history.location;
    keepRowInView(ROWS, trigger);
    const openedAt = state.transactionOpenedAt ?? OPENED_BY_ADDRESS;
    if (openedAt > OPENED_BY_ADDRESS) {
      holdPageScroll();
      stepBackBefore(openedAt, () => returnFocusTo(detailsOpener));
      return;
    }

    void changePage({
      replace: true,
      resetScroll: false,
      search: (prev) => ({...prev, transactionId: undefined}),
    }).then(() => returnFocusTo(detailsOpener, {preventScroll: true}));
  };

  return {openTransaction, closeTransaction, detailsOpener};
}
