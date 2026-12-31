import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransactionBulkCategoryResult} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {
  type UndoableBulkEdit,
  keepLastBulkEdit,
  lastBulkEdit,
} from '@/features/banking/api/last-bulk-edit';
import {writeTransactions} from '@/features/banking/api/transaction-writes';
import {replacesUndo, undoReference} from '@/features/banking/api/undo-reference';
import type {CorrectionPhase} from '@/features/banking/api/use-category-correction';
import {
  type CorrectionAttempt,
  LEFT_UNCONFIRMED,
  UnconfirmedSaveError,
  sendCorrection,
  useCorrectionAttempt,
  useSettleOnReconnect,
} from '@/features/banking/api/use-correction-attempt';
import {getSessionSignal, isReportedElsewhere} from '@/utils/api';

import {type BulkEdit, bulkOutcome, bulkRequest} from '../utils/bulk-edits';
import {correctionFailure} from '../utils/details';
import {UNDO_LAST_BULK_EDIT, useUndoBulkEdit} from './use-undo-bulk-edit';

type BulkAnswer = BankTransactionBulkCategoryResult;

export type BulkSave = ReturnType<typeof useBulkEdit>;

export function useBulkEdit({isSheetOpen, onSaved}: {isSheetOpen: boolean; onSaved: () => void}) {
  const queryClient = useQueryClient();
  const {offerUndo} = useUndoBulkEdit();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: (attempt: CorrectionAttempt<BulkEdit>) => {
      const {path, body, ids, refresh} = bulkRequest(attempt);
      return writeTransactions<BulkAnswer>(queryClient, {
        kind: attempt.kind,
        ids,
        send: () => sendCorrection<BulkAnswer, object>(path, {...body, saveId: attempt.saveId}),
        changedSomething: replacesUndo,
        refresh: () => refresh(queryClient),
      });
    },
  });
  const {
    unconfirmed,
    save: sendNew,
    repeat,
    end,
  } = useCorrectionAttempt<BulkEdit, BulkAnswer>(mutateAsync);
  const [sending, setSending] = useState<BulkEdit | null>(null);
  const [failed, setFailed] = useState(false);
  const screen = useRef({isSheetOpen, isMounted: true});
  useEffect(() => {
    screen.current = {isSheetOpen, isMounted: true};
    return () => {
      screen.current = {isSheetOpen: false, isMounted: false};
    };
  }, [isSheetOpen]);

  const leaving = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaving.current =
      unconfirmed && !isPending
        ? () => {
            notice.failure(LEFT_UNCONFIRMED);
            void bulkRequest(unconfirmed).refresh(queryClient);
          }
        : null;
  });
  useEffect(() => {
    const session = getSessionSignal();
    return () => {
      if (!session.aborted) leaving.current?.();
    };
  }, []);

  const settle = async (edit: BulkEdit, sent: Promise<BulkAnswer>) => {
    const session = getSessionSignal();
    setFailed(false);
    setSending(edit);
    try {
      const {updated, leftAsIs = 0, ...saved} = await sent;
      const text = bulkOutcome(edit, updated, leftAsIs);
      const reference = undoReference(saved, updated);
      if (reference) {
        const undoable: UndoableBulkEdit = {
          ...reference,
          refresh: () => bulkRequest(edit).refresh(queryClient),
        };
        keepLastBulkEdit(queryClient, undoable, session);
        offerUndo(undoable, text);
      } else {
        const earlier = lastBulkEdit(queryClient);
        if (earlier) offerUndo(earlier, text, UNDO_LAST_BULK_EDIT);
        else notice(text);
      }
      onSaved();
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      const {isSheetOpen: sheetShowsIt, isMounted} = screen.current;
      if (error instanceof UnconfirmedSaveError) {
        if (!isMounted) notice.failure(error.message);
      } else if (sheetShowsIt) setFailed(true);
      else notice.failure(correctionFailure('failed'));
    } finally {
      setSending(null);
    }
  };
  const check = () => {
    if (unconfirmed && !isPending) void settle(unconfirmed, repeat(unconfirmed));
  };
  useSettleOnReconnect(unconfirmed, check);

  const phase = (): CorrectionPhase => {
    if (isPending) return unconfirmed ? 'checking' : 'saving';
    if (unconfirmed) return 'unreachable';
    return failed ? 'failed' : 'idle';
  };
  return {
    phase: phase(),
    sent: isPending ? (sending ?? unconfirmed) : unconfirmed,
    save: (edit: BulkEdit) => void settle(edit, sendNew(edit)),
    check,
    forgetFailure: () => setFailed(false),
    giveUp: () => {
      if (!unconfirmed) return;
      end();
      void bulkRequest(unconfirmed).refresh(queryClient);
    },
  };
}
