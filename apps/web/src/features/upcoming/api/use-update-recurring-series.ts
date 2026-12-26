import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  RecurringContinuationUpdate,
  RecurringSeriesCancelledUpdate,
  RecurringSeriesHiddenUpdate,
} from '@wisp/contracts';
import {useState} from 'react';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {HttpError, api, reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {saveFailureText} from '@/utils/save-failure';

import type {Cancelling} from '../utils/cancelling';

export type SeriesChange =
  | {kind: 'hidden'; key: string; hidden: boolean}
  | {kind: 'linked'; key: string; linked: boolean; previousName: string}
  | Cancelling;

export type SaveFailure = {change: SeriesChange; text: string};

function request(change: SeriesChange) {
  const url = `/recurring-series/${change.key}`;
  switch (change.kind) {
    case 'hidden':
      return {
        url: `${url}/hidden`,
        body: {hidden: change.hidden} satisfies RecurringSeriesHiddenUpdate,
      };
    case 'linked':
      return {
        url: `${url}/continuation`,
        body: {linked: change.linked} satisfies RecurringContinuationUpdate,
      };
    case 'cancelled':
      return {
        url: `${url}/cancelled`,
        body: {cancelledOn: change.on} satisfies RecurringSeriesCancelledUpdate,
      };
  }
}

function inverse(change: SeriesChange): SeriesChange {
  switch (change.kind) {
    case 'hidden':
      return {...change, hidden: !change.hidden};
    case 'linked':
      return {...change, linked: !change.linked};
    case 'cancelled':
      return {...change, on: change.before, before: change.on};
  }
}

const undoId = (change: SeriesChange) =>
  change.kind === 'linked'
    ? `recurring-linked-${change.previousName}`
    : `recurring-${change.kind}-${change.key}`;

function message(change: SeriesChange) {
  switch (change.kind) {
    case 'hidden':
      return change.hidden ? 'Hidden from recurring payments.' : 'Counted as recurring again.';
    case 'linked':
      return change.linked
        ? `Linked with ${change.previousName} again.`
        : `Unlinked from ${change.previousName}.`;
    case 'cancelled':
      return change.on
        ? `${change.name} is marked as cancelled.`
        : `${change.name} is no longer marked as cancelled.`;
  }
}

export function failureOf(change: SeriesChange) {
  switch (change.kind) {
    case 'hidden':
      return change.hidden
        ? "Couldn't hide this recurring payment. Try again."
        : "Couldn't count this as recurring again. Try again.";
    case 'linked':
      return change.linked
        ? `Couldn't link with ${change.previousName}. Try again.`
        : `Couldn't unlink from ${change.previousName}. Try again.`;
    case 'cancelled':
      return change.on
        ? "Couldn't mark this as cancelled. Try again."
        : "Couldn't take back the cancellation. Try again.";
  }
}

export function useUpdateRecurringSeries({
  showsFailures = () => false,
}: {showsFailures?: () => boolean} = {}) {
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState<SaveFailure | null>(null);
  const refresh = (change: SeriesChange) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: recurringQueryKeys.root,
        predicate: ({queryKey}) => change.kind === 'linked' || queryKey[1] !== 'payments',
      }),
      queryClient.invalidateQueries({queryKey: dashboardQueryKeys.standsOutRoot}),
    ]);
  const {mutateAsync, isPending, variables} = useMutation<void, HttpError, SeriesChange>({
    mutationFn: async (change) => {
      const {url, body} = request(change);
      await api.patch<void>(url, body, {failsInPlace: true});
    },
    onSuccess: (_, change) => refresh(change),
    onError: (_, change) => void refresh(change),
  });

  const save = async (change: SeriesChange, undoable: boolean) => {
    setFailed(null);
    try {
      await mutateAsync(change);
    } catch (error) {
      if (wasToasted(error)) return;
      if (showsFailures()) setFailed({change, text: saveFailureText(error, failureOf(change))});
      else if (!reportedAsOfflineOrRateLimit(error)) notice.failure(failureOf(change));
      return;
    }
    const id = undoId(change);
    notice.close(id);
    notice(
      message(change),
      undoable ? {id, action: {label: 'Undo', run: () => save(inverse(change), false)}} : {},
    );
  };

  return {
    update: (change: SeriesChange) => save(change, true),
    isPending,
    saving: isPending ? (variables ?? null) : null,
    failed,
  };
}

export type SeriesUpdates = ReturnType<typeof useUpdateRecurringSeries>;
