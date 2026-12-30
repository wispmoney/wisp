import {useRouter, useRouterState} from '@tanstack/react-router';
import {useLayoutEffect, useRef} from 'react';

import {detailsIn} from '@/utils/details-address';
import {canTakeFocusBack} from '@/utils/is-shown';
import {keepInPlace, keepRowInView} from '@/utils/page-scroller';
import {returnFocusTo} from '@/utils/return-focus';

import {useChangePage} from './use-change-page';
import {useDetailsSteps} from './use-details';
import {useListedRow} from './use-listed-row';

const ROWS = 'main [data-testid^="bank-transaction-row-"]';

const rowOf = (transactionId: string) => `bank-transaction-row-${transactionId}`;

export function useBankTransactionInspector(shownId: string | undefined) {
  const changePage = useChangePage<'/transactions/'>();
  const router = useRouter();
  const {close} = useDetailsSteps();
  const transactionTriggerRef = useRef<HTMLElement | null>(null);
  const isOpen = useRouterState({
    select: ({location: {pathname, search}}) => detailsIn(pathname, search) !== undefined,
  });

  const shownRow = shownId && rowOf(shownId);
  const lastRow = useRef(shownRow);
  useLayoutEffect(() => {
    if (shownRow) lastRow.current = shownRow;
  }, [shownRow]);
  const {remember, rowOrNearest} = useListedRow(ROWS, shownRow);
  const detailsOpener = () => {
    const trigger = transactionTriggerRef.current;
    return canTakeFocusBack(trigger) ? trigger : rowOrNearest(lastRow.current);
  };

  const openTransaction = (transactionId: string, trigger: HTMLElement) => {
    transactionTriggerRef.current = trigger;
    remember(rowOf(transactionId));
    keepInPlace(trigger);
    const {details, __TSR_index: index} = router.history.location.state;
    const opened = {index, isOwnPage: true};
    const start = isOpen ? details?.start : opened;
    void changePage({
      replace: isOpen,
      resetScroll: false,
      search: (prev) => ({...prev, transactionId, open: undefined}),
      state: {
        details: {
          start: start?.isOwnPage ? start : undefined,
          first: {kind: 'transaction', search: {transactionId}},
          below: [],
        },
      },
    });
  };

  const closeTransaction = (returnTo?: HTMLElement) => {
    if (returnTo) transactionTriggerRef.current = returnTo;
    keepRowInView(ROWS, detailsOpener());
    close(() => returnFocusTo(detailsOpener, {preventScroll: true}));
  };

  return {openTransaction, closeTransaction, detailsOpener};
}
