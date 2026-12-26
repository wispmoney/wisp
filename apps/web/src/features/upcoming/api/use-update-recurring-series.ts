import {type QueryKey, useMutation, useQueryClient} from '@tanstack/react-query';
import type {RecurringSeries, RecurringSeriesLists, StandsOut} from '@wisp/contracts';
import {useCallback, useState} from 'react';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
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

type StandsOutAnswers = [QueryKey, StandsOut | undefined][];
type Save = {
  change: SeriesChange;
  target: RecurringSeries;
  place: SavePlace;
  standsOut: StandsOutAnswers;
};

const withoutSeries = (answer: StandsOut | undefined, key: string) =>
  answer && {
    ...answer,
    items: answer.items.filter((item) => !('series' in item) || item.series.key !== key),
  };

export function useUpdateRecurringSeries(series: RecurringSeries) {
  const queryClient = useQueryClient();
  const today = useLocalDate();
  const listedSeries = () => {
    const lists = queryClient.getQueryData<RecurringSeriesLists>(recurringQueryKeys.lists(today));
    return lists ? [...lists.expenses.series, ...lists.income.series] : [];
  };
  const failures = {
    hidden: useFailureReport(failedTexts('hidden', series)),
    linked: useFailureReport(failedTexts('linked', series)),
    cancelled: useFailureReport(failedTexts('cancelled', series)),
    answer: useFailureReport(failedTexts('cancelled', series)),
  };
  const [failedAnswer, setFailedAnswer] = useState<SeriesChange | null>(null);
  const showOnHome = async ({change, standsOut}: Save) => {
    if (change.kind !== 'hidden') return;
    const {to: isHidden, series} = change;
    await queryClient.cancelQueries({queryKey: dashboardQueryKeys.standsOutRoot});
    for (const [queryKey, answer] of standsOut)
      queryClient.setQueryData(queryKey, isHidden ? withoutSeries(answer, series.key) : answer);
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
      await showOnHome(save);
      await refresh(save);
    },
    onError: (_, save) => void refresh(save),
  });

  const save = async (next: Save, isUndo: boolean) => {
    const {change} = next;
    const known = new Set(listedSeries().map(({key}) => key));
    if (next.place === 'answer') setFailedAnswer(null);
    const fail = failures[next.place].attempt(failedText(change));
    try {
      await mutateAsync(next);
    } catch (error) {
      fail(error);
      if (next.place === 'answer') setFailedAnswer(change);
      return;
    }
    const id = `recurring-${change.kind}-${change.series.key}`;
    const undo = () => {
      const listed = listedSeries();
      const target =
        listed.find(({key}) => key === change.series.key) ??
        relinkedSeries(change.series, listed, known) ??
        change.series;
      return save({...next, change: inverseOf(change), target, place: change.kind}, true);
    };
    notice.close(id);
    notice(savedText(change), isUndo ? {} : {id, action: {label: 'Undo', run: undo}});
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
      save(
        {
          change,
          target: change.series,
          place,
          standsOut: queryClient.getQueriesData<StandsOut>({
            queryKey: dashboardQueryKeys.standsOutRoot,
          }),
        },
        false,
      ),
    isPending,
    saving: isPending ? (variables ?? null) : null,
    failures,
    failedAnswer,
    trackShown,
  };
}

export type SeriesUpdates = ReturnType<typeof useUpdateRecurringSeries>;
