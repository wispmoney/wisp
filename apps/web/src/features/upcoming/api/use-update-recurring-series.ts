import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {useCallback, useState} from 'react';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {SIGNED_LISTS} from '@/features/banking/api/signed-lists';
import {allSeries, withHidden} from '@/features/banking/utils/hidden-series';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useLocalDate} from '@/hooks/use-local-date';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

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

type SavePlace = ChangeKind | 'answer';

export type FailedChanges = Partial<Record<ChangeKind, string>>;

type Save = {change: SeriesChange; target: RecurringSeries; place: SavePlace};

export function useUpdateRecurringSeries(series: RecurringSeries, before: FailedChanges = {}) {
  const queryClient = useQueryClient();
  const today = useLocalDate();
  const listedSeries = () => {
    const lists = queryClient.getQueryData<RecurringSeriesLists>(recurringQueryKeys.lists(today));
    return lists ? allSeries(lists) : [];
  };
  const failures = {
    hidden: useFailureReport(failedTexts('hidden', series), {before: before.hidden}),
    linked: useFailureReport(failedTexts('linked', series), {before: before.linked}),
    cancelled: useFailureReport(failedTexts('cancelled', series), {before: before.cancelled}),
    answer: useFailureReport(failedTexts('cancelled', series)),
  };
  const [failedAnswer, setFailedAnswer] = useState<SeriesChange | null>(null);
  const storeHidden = async ({change, target}: Save) => {
    if (change.kind !== 'hidden') return;
    const queryKey = recurringQueryKeys.lists(today);
    await queryClient.cancelQueries({queryKey});
    queryClient.setQueryData<RecurringSeriesLists>(
      queryKey,
      (lists) => lists && withHidden(lists, target.key, change.to, change.series),
    );
  };
  const refresh = ({change}: Save) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: recurringQueryKeys.root,
        predicate: ({queryKey}) => change.kind === 'linked' || queryKey[1] !== 'payments',
      }),
      ...[
        dashboardQueryKeys.standsOutRoot,
        bankQueryKeys.transactionsRoot,
        merchantQueryKeys.root,
        ...SIGNED_LISTS,
      ].map((queryKey) => queryClient.invalidateQueries({queryKey})),
    ]);
  const {mutateAsync, isPending, variables} = useMutation<void, HttpError, Save>({
    meta: {savesChange: true},
    mutationFn: async ({change, target}) => {
      const {url, body} = requestOf(change, target);
      await api.patch<void>(url, body, {failsInPlace: true});
    },
    onSuccess: async (_, save) => {
      await storeHidden(save);
      const refreshed = refresh(save);
      if (save.change.kind !== 'hidden') await refreshed;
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
      return save({change: inverseOf(change), target, place: change.kind}, true);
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
      save({change, target: change.series, place}, false),
    isPending,
    saving: isPending ? (variables ?? null) : null,
    failures,
    failedAnswer,
    trackShown,
  };
}

export type SeriesUpdates = ReturnType<typeof useUpdateRecurringSeries>;
