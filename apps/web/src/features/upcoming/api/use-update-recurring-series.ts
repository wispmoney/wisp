import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {RecurringContinuationUpdate, RecurringSeriesHiddenUpdate} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {HttpError, api, wasToasted} from '@/utils/api';

type Change =
  | {kind: 'hidden'; key: string; hidden: boolean}
  | {kind: 'linked'; key: string; linked: boolean; previousName: string};

const request = (change: Change) =>
  change.kind === 'hidden'
    ? {
        url: `/recurring-series/${change.key}/hidden`,
        body: {hidden: change.hidden} satisfies RecurringSeriesHiddenUpdate,
      }
    : {
        url: `/recurring-series/${change.key}/continuation`,
        body: {linked: change.linked} satisfies RecurringContinuationUpdate,
      };

const inverse = (change: Change): Change =>
  change.kind === 'hidden'
    ? {...change, hidden: !change.hidden}
    : {...change, linked: !change.linked};

const undoId = (change: Change) =>
  change.kind === 'hidden'
    ? `recurring-hidden-${change.key}`
    : `recurring-linked-${change.previousName}`;

function message(change: Change) {
  if (change.kind === 'hidden')
    return change.hidden ? 'Hidden from recurring payments.' : 'Counted as recurring again.';
  return change.linked
    ? `Linked with ${change.previousName} again.`
    : `Unlinked from ${change.previousName}.`;
}

function failure(change: Change) {
  if (change.kind === 'hidden')
    return change.hidden
      ? "Couldn't hide this recurring payment. Try again."
      : "Couldn't count this as recurring again. Try again.";
  return change.linked
    ? `Couldn't link with ${change.previousName}. Try again.`
    : `Couldn't unlink from ${change.previousName}. Try again.`;
}

export const useUpdateRecurringSeries = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending, variables} = useMutation<void, HttpError, Change>({
    mutationFn: async (change) => {
      const {url, body} = request(change);
      await api.patch<void>(url, body);
    },
    onSuccess: (_, change) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: recurringQueryKeys.root,
          predicate: ({queryKey}) => change.kind === 'linked' || queryKey[1] !== 'payments',
        }),
        queryClient.invalidateQueries({queryKey: dashboardQueryKeys.standsOutRoot}),
      ]),
  });

  const save = async (change: Change, undoable: boolean) => {
    try {
      await mutateAsync(change);
    } catch (error) {
      if (!wasToasted(error)) notice.failure(failure(change));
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
    update: (change: Change) => save(change, true),
    isPending,
    saving: isPending ? (variables ?? null) : null,
  };
};
