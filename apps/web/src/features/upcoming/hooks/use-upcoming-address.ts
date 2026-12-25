import {type HistoryState, useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import type {RecurringSeriesDirection} from '@wisp/contracts';
import {useCallback, useEffect, useRef, useState} from 'react';

import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';

declare module '@tanstack/react-router' {
  interface HistoryState {
    seriesOpenedAt?: number;
    allRecurringOpenedAt?: number;
  }
}

const OPEN_ALL = '[data-open-all]:enabled';
const ROWS = 'main [data-series-key]';

const pageTitle = () => document.querySelector<HTMLElement>('h1');
const focusTitle = () => pageTitle()?.focus({preventScroll: true});
const rows = () => [...document.querySelectorAll<HTMLElement>(ROWS)];
const rowButton = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('button');

const sameEntry = ({seriesOpenedAt, allRecurringOpenedAt}: HistoryState) => ({
  seriesOpenedAt,
  allRecurringOpenedAt,
});

export function useUpcomingAddress(search: RecurringSearch) {
  const {series, view} = search;
  const isAll = view === 'all';
  const navigate = useNavigate({from: '/upcoming/'});
  const router = useRouter();
  const opener = useRef<{button: HTMLElement | null; place: number} | null>(null);
  const shown = useRef(series);
  const [lateFrom, setLateFrom] = useState<RecurringSeriesDirection>();
  const hasArrived = useRouterState({select: ({status}) => status === 'idle'});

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

  const openerNow = useCallback((key: string | undefined) => {
    const {button = null, place = 0} = opener.current ?? {};
    if (button?.isConnected) return button;
    const listed = rows();
    const own = listed.find((row) => row.dataset.seriesKey === key);
    return rowButton(own ?? listed[Math.min(place, listed.length - 1)]) ?? pageTitle();
  }, []);

  const returnFocus = useCallback(() => {
    const target = openerNow(shown.current);
    target?.focus({preventScroll: true});
  }, [openerNow]);

  useEffect(() => {
    if (shown.current && !series && opener.current) returnFocus();
    shown.current = series;
  }, [series, returnFocus]);

  const wasAll = useRef(isAll);
  useEffect(() => {
    if (wasAll.current === isAll) return;
    wasAll.current = isAll;
    if (lateFrom) return;
    const button = isAll ? null : document.querySelector<HTMLElement>(OPEN_ALL);
    if (button) button.focus({preventScroll: true});
    else focusTitle();
  }, [isAll, lateFrom]);

  const giveUpLate = useCallback(() => {
    setLateFrom(undefined);
    focusTitle();
  }, []);

  const openSeries = (key: string, button: HTMLElement) => {
    opener.current = {button, place: rows().findIndex((row) => row.contains(button))};
    keepInPlace(button);
    const {__TSR_index: index} = router.history.location.state;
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

  const closeSeries = () => {
    opener.current ??= {button: null, place: 0};
    keepRowInView(ROWS, openerNow(series));
    holdPageScroll();
    goBackTo(router.history.location.state.seriesOpenedAt, {
      series: undefined,
      payment: undefined,
    });
  };

  const show = (next: Pick<RecurringSearch, 'kind' | 'day' | 'view'>) => {
    opener.current = null;
    const {seriesOpenedAt, allRecurringOpenedAt} = router.history.location.state;
    const leavesAll = isAll && 'view' in next;
    const openedAt = (leavesAll ? allRecurringOpenedAt : undefined) ?? seriesOpenedAt;
    if (series && !leavesAll) holdPageScroll();
    goBackTo(openedAt, {series: undefined, payment: undefined, ...next}, {changesEntry: true});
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
    goBackTo(router.history.location.state.allRecurringOpenedAt, {
      view: undefined,
      series: undefined,
      payment: undefined,
    });
  };

  return {
    change,
    openSeries,
    closeSeries,
    returnFocus,
    show,
    openAll,
    leaveAll,
    isAll,
    lateFrom: hasArrived ? lateFrom : undefined,
    leadToLate: setLateFrom,
    giveUpLate,
  };
}
