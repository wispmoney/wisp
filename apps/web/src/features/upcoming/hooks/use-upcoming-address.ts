import {type HistoryState, useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';

declare module '@tanstack/react-router' {
  interface HistoryState {
    seriesOpenedAt?: number;
    paymentOpenedAt?: number;
    allRecurringOpenedAt?: number;
  }
}

const OPEN_ALL = '[data-open-all]:enabled';
const ROWS = 'main [data-series-key]';

const pageTitle = () => document.querySelector<HTMLElement>('h1');
const focusTitle = () => pageTitle()?.focus({preventScroll: true});
const rows = () => [...document.querySelectorAll<HTMLElement>(ROWS)];
const rowButton = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('button');

const sameEntry = ({seriesOpenedAt, paymentOpenedAt, allRecurringOpenedAt}: HistoryState) => ({
  seriesOpenedAt,
  paymentOpenedAt,
  allRecurringOpenedAt,
});

export function useUpcomingAddress(search: RecurringSearch) {
  const {series, view} = search;
  const isAll = view === 'all';
  const navigate = useNavigate({from: '/upcoming/'});
  const router = useRouter();
  const opener = useRef<{button: HTMLElement | null; place: number} | null>(null);
  const shown = useRef(series);

  const change = useCallback(
    (next: Partial<RecurringSearch>) =>
      void navigate({
        replace: true,
        resetScroll: false,
        search: (prev) => ({...prev, ...next}),
        state: sameEntry,
      }),
    [navigate],
  );

  const goBackTo = (
    openedAt: number | undefined,
    next: Partial<RecurringSearch>,
    {changesEntry = false} = {},
  ) => {
    const index = router.history.location.state.__TSR_index;
    if (openedAt === undefined || openedAt > index) return change(next);
    if (changesEntry) {
      const stop = router.history.subscribe(() => {
        stop();
        void navigate({
          replace: true,
          resetScroll: false,
          search: {...search, ...next},
          state: sameEntry(router.history.location.state),
        });
      });
    }
    router.history.go(openedAt - 1 - index);
  };

  const leaveOpened = (
    openedAt: 'seriesOpenedAt' | 'allRecurringOpenedAt',
    next: Partial<RecurringSearch>,
    {changesEntry = false} = {},
  ) => {
    const {state} = router.history.location;
    const own = state[openedAt];
    if (own !== undefined) return goBackTo(own, next, {changesEntry});
    const later = state.seriesOpenedAt ?? state.paymentOpenedAt;
    goBackTo(later, next, {changesEntry: true});
  };

  const openerNow = useCallback((key: string | undefined) => {
    const {button = null, place = 0} = opener.current ?? {};
    if (button?.isConnected) return button;
    const listed = rows();
    const own = listed.find((row) => row.dataset.seriesKey === key);
    return rowButton(own ?? listed[Math.min(place, listed.length - 1)]) ?? pageTitle();
  }, []);

  const seriesOpener = useCallback(() => opener.current && openerNow(shown.current), [openerNow]);
  const returnFocus = useCallback(
    () => seriesOpener()?.focus({preventScroll: true}),
    [seriesOpener],
  );

  useEffect(() => {
    if (shown.current && !series && opener.current) returnFocus();
    shown.current = series;
  }, [series, returnFocus]);

  const wasAll = useRef(isAll);
  useEffect(() => {
    if (wasAll.current === isAll) return;
    wasAll.current = isAll;
    const button = isAll ? null : document.querySelector<HTMLElement>(OPEN_ALL);
    if (button) button.focus({preventScroll: true});
    else focusTitle();
  }, [isAll]);

  const openSeries = (key: string, button: HTMLElement) => {
    opener.current = {button, place: rows().findIndex((row) => row.contains(button))};
    keepInPlace(button);
    const {paymentOpenedAt, __TSR_index: index} = router.history.location.state;
    if (search.payment)
      return goBackTo(paymentOpenedAt, {series: key, payment: undefined}, {changesEntry: true});
    void navigate({
      replace: series !== undefined,
      resetScroll: false,
      search: (prev) => ({...prev, series: key, payment: undefined}),
      state: (prev) => ({
        ...sameEntry(prev),
        ...(series === undefined && {seriesOpenedAt: index + 1}),
      }),
    });
  };

  const showPayment = (payment: string | null) => {
    const {paymentOpenedAt, __TSR_index: index} = router.history.location.state;
    if (payment === null) return goBackTo(paymentOpenedAt, {payment: undefined});
    if (search.payment) return change({payment});
    void navigate({
      resetScroll: false,
      search: (prev) => ({...prev, payment}),
      state: (prev) => ({...sameEntry(prev), paymentOpenedAt: index + 1}),
    });
  };

  const closeSeries = () => {
    opener.current ??= {button: null, place: 0};
    keepRowInView(ROWS, openerNow(series));
    holdPageScroll();
    leaveOpened('seriesOpenedAt', {series: undefined, payment: undefined});
  };

  const show = (next: Pick<RecurringSearch, 'kind' | 'day'>) => {
    opener.current = null;
    if (series) holdPageScroll();
    leaveOpened(
      'seriesOpenedAt',
      {series: undefined, payment: undefined, ...next},
      {changesEntry: true},
    );
  };

  const openAll = () => {
    opener.current = null;
    const {__TSR_index: index} = router.history.location.state;
    void navigate({
      search: {view: 'all'},
      state: {allRecurringOpenedAt: index + 1},
    });
  };

  const leaveAll = () => {
    opener.current = null;
    leaveOpened('allRecurringOpenedAt', {
      view: undefined,
      series: undefined,
      payment: undefined,
    });
  };

  return {
    change,
    openSeries,
    showPayment,
    closeSeries,
    seriesOpener,
    returnFocus,
    show,
    openAll,
    leaveAll,
    isAll,
  };
}
