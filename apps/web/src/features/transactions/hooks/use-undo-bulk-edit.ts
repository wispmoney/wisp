import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransactionUndoResult} from '@wisp/contracts';

import {useNotice} from '@/components/core/use-notice';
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

const UNDO_BULK_EDIT = ['undo-bulk-edit'];

const FAILURES = {
  gone: "This change can't be undone any more.",
  failed: "Couldn't undo the change.",
  unknown: "Couldn't confirm the undo.",
} as const;

export function useUndoBulkEdit() {
  const queryClient = useQueryClient();
  const notice = useNotice();
  const {mutateAsync} = useMutation({
    mutationKey: UNDO_BULK_EDIT,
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
  const offerUndo = (edit: UndoableBulkEdit, text: string, label = 'Undo') => {
    const {close} = notice(text, {label, run: () => undo(edit)});
    offerLastBulkUndo(queryClient, edit, close);
  };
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
        notice(FAILURES.gone);
      } else offerUndo(edit, FAILURES[failure], 'Try again');
    }
  };
  return {offerUndo, undo};
}

export const UNDO_LAST_BULK_EDIT = 'Undo last bulk edit';

export function useMenuUndo() {
  const edit = useLastBulkEdit();
  const {undo} = useUndoBulkEdit();
  const isUndoing = useIsMutating({mutationKey: UNDO_BULK_EDIT}) > 0;
  return edit && {isUndoing, undo: () => void undo(edit)};
}
