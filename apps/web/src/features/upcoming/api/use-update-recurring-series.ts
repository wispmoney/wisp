import {type Query, useMutation, useQueryClient} from '@tanstack/react-query';
import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {useCallback, useState} from 'react';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {allSeries, withHidden} from '@/features/banking/utils/hidden-series';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useLocalDate} from '@/hooks/use-local-date';
import {HttpError, api} from '@/utils/api';

import {relinkedSeries} from '../utils/relinked-series';
import {
  type ChangeKind,
  type SeriesChange,
  failedText,
  failedTexts,
  inverseOf,
  requestOf,
  savedText,
} from '../utils/series-change';

export type SavePlace = ChangeKind | 'answer';

type Next = {change: SeriesChange; target: RecurringSeries; place: SavePlace};
type Save = Next & {onSaved: (refreshed: Promise<unknown>) => void};

const isLists = ({queryKey}: Query) =>
  queryKey[1] === 'lists' || queryKey[1] === 'lists-and-expected';

export function useUpdateRecurringSeries(series: RecurringSeries) {
  const queryClient = useQueryClient();
  const today = useLocalDate();
  const listedSeries = () => {
    const lists = queryClient.getQueryData<RecurringSeriesLists>(recurringQueryKeys.lists(today));
    return lists ? allSeries(lists) : [];
  };
  const failures = {
    hidden: useFailureReport(failedTexts('hidden', series)),
    linked: useFailureReport(failedTexts('linked', series)),
    cancelled: useFailureReport(failedTexts('cancelled', series)),
    answer: useFailureReport(failedTexts('cancelled', series)),
  };
  const [failedAnswer, setFailedAnswer] = useState<SeriesChange | null>(null);
  const storeHidden = async ({change, target}: Save) => {
    if (change.kind !== 'hidden') return;
    await queryClient.cancelQueries({queryKey: recurringQueryKeys.root, predicate: isLists});
    queryClient.setQueryData<RecurringSeriesLists>(
      recurringQueryKeys.lists(today),
      (lists) => lists && withHidden(lists, target.key, change.to, change.series),
    );
  };
  const refresh = ({change}: Save) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: recurringQueryKeys.root,
        predicate: ({queryKey}) => change.kind === 'linked' || queryKey[1] !== 'payments',
      }),
      queryClient.invalidateQueries({queryKey: dashboardQueryKeys.standsOutRoot}),
    ]);
  const {mutateAsync, isPending, variables} = useMutation<void, HttpError, Save>({
    mutationFn: async ({change, target}) => {
      const {url, body} = requestOf(change, target);
      await api.patch<void>(url, body, {failsInPlace: true});
    },
    onSuccess: async (_, save) => {
      await storeHidden(save);
      const refreshed = refresh(save);
      save.onSaved(refreshed);
      await refreshed;
    },
    onError: (_, save) => void refresh(save),
  });

  const save = async (next: Next, isUndo: boolean) => {
    const {change} = next;
    const known = new Set(listedSeries().map(({key}) => key));
    if (next.place === 'answer') setFailedAnswer(null);
    const fail = failures[next.place].attempt(failedText(change));
    const id = `recurring-${change.kind}-${change.series.key}`;
    const undo = async (refreshed: Promise<unknown>) => {
      if (change.kind === 'linked') await refreshed;
      const listed = listedSeries();
      const target =
        listed.find(({key}) => key === change.series.key) ??
        relinkedSeries(change.series, listed, known) ??
        change.series;
      return save({change: inverseOf(change), target, place: change.kind}, true);
    };
    const onSaved = (refreshed: Promise<unknown>) => {
      notice.close(id);
      const action = {label: 'Undo', run: () => undo(refreshed)};
      notice(savedText(change), isUndo ? {} : {id, action});
    };
    try {
      await mutateAsync({...next, onSaved});
    } catch (error) {
      fail(error);
      if (next.place === 'answer') setFailedAnswer(change);
    }
  };

  const {trackShown: trackHidden} = failures.hidden;
  const {trackShown: trackLinked} = failures.linked;
  const {trackShown: trackCancelled} = failures.cancelled;
  const {trackShown: trackAnswer} = failures.answer;
  const trackShown = useCallback(
    (shown: boolean) => {
      for (const track of [trackHidden, trackLinked, trackCancelled, trackAnswer]) track(shown);
    },
    [trackHidden, trackLinked, trackCancelled, trackAnswer],
  );

  return {
    update: (change: SeriesChange, place: SavePlace = change.kind) =>
      save({change, target: change.series, place}, false),
    isPending,
    saving: isPending ? (variables ?? null) : null,
    failures,
    failedAnswer,
    trackShown,
  };
}

export type SeriesUpdates = ReturnType<typeof useUpdateRecurringSeries>;
