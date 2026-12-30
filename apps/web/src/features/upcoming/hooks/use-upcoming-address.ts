import {type HistoryState, useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {useChangePage} from '@/hooks/use-change-page';
import {canTakeFocusBack} from '@/utils/is-shown';
import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';

declare module '@tanstack/react-router' {
  interface HistoryState {
    panelOpenedAt?: number;
    seriesOpenedAt?: number;
    paymentOpenedAt?: number;
  }
}

const OPEN_ALL = '[data-open-all]:enabled';
const ROWS = 'main [data-series-key]';
const NO_SERIES = {series: undefined, payment: undefined};
const NO_PANEL = {...NO_SERIES, view: undefined, month: undefined};

const pageTitle = () => document.querySelector<HTMLElement>('h1');
const allOpener = () => document.querySelector<HTMLElement>(OPEN_ALL) ?? pageTitle();
const rows = () => [...document.querySelectorAll<HTMLElement>(ROWS)];
const rowButton = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('button');

const sameEntry = ({panelOpenedAt, seriesOpenedAt, paymentOpenedAt}: HistoryState) => ({
  panelOpenedAt,
  seriesOpenedAt,
  paymentOpenedAt,
});

export function useUpcomingAddress(search: RecurringSearch) {
  const {series, view} = search;
  const navigate = useNavigate({from: '/upcoming/'});
  const changePage = useChangePage<'/upcoming/'>();
  const router = useRouter();
  const opener = useRef<{button: HTMLElement | null; place: number} | null>(null);
  const shown = useRef(series);

  const change = useCallback(
    (next: Partial<RecurringSearch>) =>
      void changePage({
        replace: true,
        resetScroll: false,
        search: (prev) => ({...prev, ...next}),
        state: sameEntry,
      }),
    [changePage],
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

  const leavePanel = (next: Partial<RecurringSearch>, {changesEntry = false} = {}) => {
    const {panelOpenedAt, seriesOpenedAt, paymentOpenedAt} = router.history.location.state;
    if (panelOpenedAt !== undefined) return goBackTo(panelOpenedAt, next, {changesEntry});
    goBackTo(seriesOpenedAt ?? paymentOpenedAt, next, {changesEntry: true});
  };

  const openerNow = useCallback((key: string | undefined) => {
    const {button = null, place = 0} = opener.current ?? {};
    if (canTakeFocusBack(button)) return button;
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

  const openSeries = (key: string, button: HTMLElement) => {
    if (!view) {
      opener.current = {button, place: rows().findIndex((row) => row.contains(button))};
      keepInPlace(button);
    }
    const {paymentOpenedAt, __TSR_index: index} = router.history.location.state;
    if (search.payment)
      return goBackTo(paymentOpenedAt, {series: key, payment: undefined}, {changesEntry: true});
    const opened = view ? {seriesOpenedAt: index + 1} : {panelOpenedAt: index + 1};
    void changePage({
      replace: series !== undefined,
      resetScroll: false,
      search: (prev) => ({...prev, series: key, payment: undefined}),
      state: (prev) => ({...sameEntry(prev), ...(series === undefined && opened)}),
    });
  };

  const showPayment = (payment: string | null) => {
    const {paymentOpenedAt, __TSR_index: index} = router.history.location.state;
    if (payment === null) return goBackTo(paymentOpenedAt, {payment: undefined});
    if (search.payment) return change({payment});
    void changePage({
      resetScroll: false,
      search: (prev) => ({...prev, payment}),
      state: (prev) => ({...sameEntry(prev), paymentOpenedAt: index + 1}),
    });
  };

  const closePanel = () => {
    if (!view) {
      opener.current ??= {button: null, place: 0};
      keepRowInView(ROWS, openerNow(series));
    }
    holdPageScroll();
    leavePanel(NO_PANEL);
  };

  const backToAll = () => {
    const {seriesOpenedAt, paymentOpenedAt} = router.history.location.state;
    holdPageScroll();
    if (seriesOpenedAt !== undefined) return goBackTo(seriesOpenedAt, NO_SERIES);
    goBackTo(paymentOpenedAt, NO_SERIES, {changesEntry: true});
  };

  const show = (next: Pick<RecurringSearch, 'kind' | 'day'>) => {
    opener.current = null;
    if (series || view) holdPageScroll();
    leavePanel({...NO_PANEL, ...next}, {changesEntry: true});
  };

  const pressAll = () => {
    if (view) return closePanel();
    opener.current = null;
    const {paymentOpenedAt, __TSR_index: index} = router.history.location.state;
    const all = {...NO_SERIES, view: 'all'} as const;
    if (series) return goBackTo(paymentOpenedAt, all, {changesEntry: true});
    void changePage({
      resetScroll: false,
      search: (prev) => ({...prev, ...all}),
      state: {panelOpenedAt: index + 1},
    });
  };

  return {
    change,
    openSeries,
    showPayment,
    closePanel,
    backToAll,
    seriesOpener,
    allOpener,
    show,
    pressAll,
  };
}
