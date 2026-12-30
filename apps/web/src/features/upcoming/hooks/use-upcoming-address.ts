import {useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef, useState} from 'react';

import {useChangePage} from '@/hooks/use-change-page';
import {useDetailsSteps} from '@/hooks/use-details';
import {useDetailsPlace} from '@/hooks/use-details-place';
import {fromOwnList} from '@/utils/details-trail';
import {canTakeFocusBack} from '@/utils/is-shown';
import {keepInPlace, keepRowInView} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';

const OPEN_ALL = '[data-open-all]:enabled';
const ROWS = 'main [data-series-key]';
const NO_PANEL = {series: undefined, payment: undefined, view: undefined, month: undefined};

const pageTitle = () => document.querySelector<HTMLElement>('h1');
const allOpener = () => document.querySelector<HTMLElement>(OPEN_ALL) ?? pageTitle();
const rows = () => [...document.querySelectorAll<HTMLElement>(ROWS)];
const rowButton = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('button');

export function useUpcomingAddress(search: RecurringSearch) {
  const {series, view} = search;
  const isOpen = series !== undefined || view !== undefined;
  const changePage = useChangePage<'/upcoming/'>();
  const {close} = useDetailsSteps();
  const router = useRouter();
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const opener = useRef<{button: HTMLElement | null; place: number} | null>(null);
  const shown = useRef({series, view});

  const change = useCallback(
    (next: Partial<RecurringSearch>) =>
      void changePage({
        replace: true,
        resetScroll: false,
        search: (prev) => ({...prev, ...next}),
        state: ({details}) => ({details}),
      }),
    [changePage],
  );

  const openerNow = useCallback((key: string | undefined) => {
    const {button = null, place = 0} = opener.current ?? {};
    if (canTakeFocusBack(button)) return button;
    const listed = rows();
    const own = listed.find((row) => row.dataset.seriesKey === key);
    return rowButton(own ?? listed[Math.min(place, listed.length - 1)]) ?? pageTitle();
  }, []);
  const seriesOpener = useCallback(
    () => opener.current && openerNow(shown.current.series),
    [openerNow],
  );

  useEffect(() => {
    if (shown.current.series && !isOpen && opener.current)
      seriesOpener()?.focus({preventScroll: true});
    if (isOpen) shown.current = {series, view};
  }, [series, view, isOpen, seriesOpener]);

  const openPanel = (own: Pick<RecurringSearch, 'series' | 'view'>) =>
    void changePage({
      replace: isOpen,
      resetScroll: false,
      search: (prev) => ({...prev, ...NO_PANEL, ...own, open: undefined}),
      state: {
        details: fromOwnList(router.history.location.state, isOpen, {
          kind: own.view ? 'allRecurring' : 'recurring',
          search: own,
        }),
      },
    });

  const openSeries = (key: string, button: HTMLElement) => {
    opener.current = {button, place: rows().findIndex((row) => row.contains(button))};
    keepInPlace(button);
    openPanel({series: key});
  };

  const closePanel = () => {
    if (!view) {
      opener.current ??= {button: null, place: 0};
      keepRowInView(ROWS, openerNow(series));
    }
    close();
  };

  const show = (next: Pick<RecurringSearch, 'kind' | 'day'>) => {
    opener.current = null;
    if (isOpen) close(() => change(next), {staysOnPage: true});
    else change(next);
  };

  const pressAll = () => {
    if (view) return closePanel();
    opener.current = null;
    openPanel({view: 'all'});
  };

  useDetailsPlace({
    panel,
    opener: () => (shown.current.view ? allOpener() : seriesOpener()),
    close: closePanel,
  });

  return {change, openSeries, setPanel, show, pressAll};
}
