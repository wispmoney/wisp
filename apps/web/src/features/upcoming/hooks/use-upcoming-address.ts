import {type HistoryState, useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';

declare module '@tanstack/react-router' {
  interface HistoryState {
    seriesOpenedAt?: number;
    allRecurringOpenedAt?: number;
  }
}

const ROWS = 'main [data-series-key]';

const rows = () => [...document.querySelectorAll<HTMLElement>(ROWS)];
const rowButton = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('button');

const sameEntry = ({seriesOpenedAt, allRecurringOpenedAt}: HistoryState) => ({
  seriesOpenedAt,
  allRecurringOpenedAt,
});

export function useUpcomingAddress({series, view}: RecurringSearch) {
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

  const goBackTo = (openedAt: number | undefined, otherwise: Partial<RecurringSearch>) => {
    const index = router.history.location.state.__TSR_index;
    if (openedAt === undefined || openedAt > index) change(otherwise);
    else router.history.go(openedAt - 1 - index);
  };

  const openerNow = useCallback((key: string | undefined) => {
    const {button = null, place = 0} = opener.current ?? {};
    if (button?.isConnected) return button;
    const listed = rows();
    const own = listed.find((row) => row.dataset.seriesKey === key);
    return (
      rowButton(own ?? listed[Math.min(place, listed.length - 1)]) ??
      document.querySelector<HTMLElement>('h1')
    );
  }, []);

  const returnFocus = useCallback(() => {
    const target = openerNow(shown.current);
    target?.focus({preventScroll: true});
  }, [openerNow]);

  useEffect(() => {
    if (shown.current && !series && opener.current) returnFocus();
    shown.current = series;
  }, [series, returnFocus]);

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
    change({series: undefined, payment: undefined, ...next});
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
    isAll: view === 'all',
  };
}
