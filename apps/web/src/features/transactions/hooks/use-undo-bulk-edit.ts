import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransactionUndoResult} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {
  type UndoableBulkEdit,
  forgetLastBulkEdit,
  offerLastBulkUndo,
  useLastBulkEdit,
} from '@/features/banking/api/last-bulk-edit';
import {writeTransactions} from '@/features/banking/api/transaction-writes';
import {undoFailure} from '@/features/banking/api/undo-reference';
import {api, isReportedElsewhere} from '@/utils/api';

import {undoOutcome} from '../utils/bulk-edits';

export const UNDO_LAST_BULK_EDIT = 'Undo last bulk edit';

type Offer = 'Undo' | typeof UNDO_LAST_BULK_EDIT | 'Try again';

const UNDO_BULK_EDIT = ['undo-bulk-edit'];

const FAILURES = {
  gone: "This change can't be undone any more.",
  failed: "Couldn't undo the change.",
  unknown: "Couldn't confirm the undo.",
} as const;

export function useUndoBulkEdit() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationKey: UNDO_BULK_EDIT,
    meta: {savesChange: true},
    mutationFn: ({undoId, refresh}: UndoableBulkEdit) =>
      writeTransactions(queryClient, {
        kind: 'undo',
        ids: 'any',
        send: () =>
          api.post<BankTransactionUndoResult>(`/bank-transactions/undo/${undoId}`, undefined, {
            quiet: true,
          }),
        refresh,
      }),
  });
  const offerUndo = (edit: UndoableBulkEdit, text: string, offer: Offer = 'Undo') =>
    offerLastBulkUndo(queryClient, edit, () => {
      const raise = offer === 'Try again' ? notice.failure : notice;
      const id = raise(text, {action: {label: offer, run: () => undo(edit)}});
      return () => notice.close(id);
    });
  const undo = async (edit: UndoableBulkEdit): Promise<void> => {
    try {
      const result = await mutateAsync(edit);
      forgetLastBulkEdit(queryClient);
      notice(undoOutcome(result));
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      const failure = undoFailure(error);
      if (failure === 'unknown') void edit.refresh();
      if (failure === 'gone') {
        forgetLastBulkEdit(queryClient);
        notice.failure(FAILURES.gone);
      } else offerUndo(edit, FAILURES[failure], 'Try again');
    }
  };
  return {offerUndo, undo};
}

export function useMenuUndo() {
  const edit = useLastBulkEdit();
  const {undo} = useUndoBulkEdit();
  const isUndoing = useIsMutating({mutationKey: UNDO_BULK_EDIT}) > 0;
  return edit && {isUndoing, undo: () => void undo(edit)};
}
