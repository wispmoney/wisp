import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNDO_ERROR_CODES,
  BANK_TRANSACTION_UNDO_WINDOW_MS,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryImpact,
  type BankTransactionCategoryImpactQuery,
  type BankTransactionUndoResult,
} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {HttpError, api, errorCode, isReportedElsewhere} from '@/utils/api';

import {invalidateBankDerivedData, refreshBankDerivedData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';
import {
  type CategoryCorrection,
  type SavedCategory,
  correctedIds,
  sendCategoryCorrection,
} from './send-category-correction';
import {mayHaveArrived, useIsWritingTransaction, writeTransactions} from './transaction-writes';
import {
  type CorrectionAttempt,
  UnconfirmedSaveError,
  useCorrectionAttempt,
} from './use-correction-attempt';

export const categoryImpactQueryOptions = (
  id: BankTransaction['id'],
  category: BankTransactionCategory,
) => ({
  queryKey: [...bankQueryKeys.transaction(id), 'category-impact', category] as const,
  queryFn: () =>
    api.get<BankTransactionCategoryImpact>(
      `/bank-transactions/${id}/category-impact?${new URLSearchParams({category} satisfies BankTransactionCategoryImpactQuery)}`,
    ),
  staleTime: 0,
  retry: false,
});

export const useCategoryImpact = (
  id: BankTransaction['id'],
  category: BankTransactionCategory | null,
) =>
  useQuery({
    ...categoryImpactQueryOptions(id, category ?? 'NEEDS_REVIEW'),
    enabled: category !== null,
  });

export type CorrectionPhase = 'idle' | 'saving' | 'checking' | 'failed' | 'unreachable';
export type CorrectionOutcome = 'saved' | 'failed' | 'unreachable' | 'reported';
export type RefreshState = 'idle' | 'refreshing' | 'retrying' | 'failed';
type UndoReference = {
  undoId: string;
  ids: BankTransaction['id'][];
  updated: number;
  deadline: number;
};
export type UndoState =
  | {kind: 'none'}
  | {kind: 'unavailable'; updated: number}
  | ({kind: 'ready'} & UndoReference)
  | ({kind: 'undoing'} & UndoReference)
  | ({kind: 'failed'} & UndoReference)
  | ({kind: 'unknown'} & UndoReference)
  | {kind: 'done'; skipped: number}
  | {kind: 'gone'};

type TakenBack = BankTransactionUndoResult & {transaction?: BankTransaction};

const read = (id: BankTransaction['id']) => api.get<BankTransaction>(`/bank-transactions/${id}`);

function undoDeadline(undoableUntil: string) {
  const now = Date.now();
  const left = Date.parse(undoableUntil) - now;
  const deviceClockIsRight = left > 0 && left <= BANK_TRANSACTION_UNDO_WINDOW_MS;
  return now + (deviceClockIsRight ? left : BANK_TRANSACTION_UNDO_WINDOW_MS);
}

function useUndo() {
  const [undo, setUndo] = useState<UndoState>({kind: 'none'});
  const canExpire = undo.kind === 'ready' || undo.kind === 'failed' || undo.kind === 'unknown';
  const deadline = canExpire ? undo.deadline : null;
  useEffect(() => {
    if (deadline === null) return;
    const end = () => setUndo({kind: 'gone'});
    const endIfPast = () => {
      if (Date.now() >= deadline) end();
    };
    const timer = window.setTimeout(end, deadline - Date.now());
    document.addEventListener('visibilitychange', endIfPast);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', endIfPast);
    };
  }, [deadline]);
  return [undo, setUndo] as const;
}

export function useCategoryCorrection(transactionId: BankTransaction['id']) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<CorrectionPhase>('idle');
  const [refresh, setRefresh] = useState<RefreshState>('idle');
  const [undo, setUndo] = useUndo();
  const writing = useIsWritingTransaction('category', transactionId);

  const refreshAfter = async (includingOpen = false, retry = false) => {
    setRefresh(retry ? 'retrying' : 'refreshing');
    const outcome = await refreshBankDerivedData(queryClient, {
      exceptTransactionId: includingOpen ? undefined : transactionId,
    });
    setRefresh(outcome === 'failed' ? 'failed' : 'idle');
  };

  const correct = useMutation({
    mutationFn: (attempt: CorrectionAttempt<CategoryCorrection>) =>
      writeTransactions(queryClient, {
        kind: 'category',
        ids: correctedIds(transactionId, attempt),
        send: () =>
          sendCategoryCorrection(transactionId, attempt, {
            quiet: true,
            onLost: () => setPhase('checking'),
          }),
        stored: ({transaction}) => transaction,
        refresh: () => refreshAfter(),
      }),
  });
  const {unconfirmed, save: sendNew, repeat, end} = useCorrectionAttempt(correct.mutateAsync);

  const restore = useMutation({
    mutationFn: ({undoId, ids}: UndoReference) =>
      writeTransactions<TakenBack>(queryClient, {
        kind: 'undo',
        ids,
        send: async () => {
          const result = await api.post<BankTransactionUndoResult>(
            `/bank-transactions/undo/${undoId}`,
            undefined,
            {quiet: true},
          );
          setUndo({kind: 'done', skipped: result.skipped});
          return {
            ...result,
            transaction: await read(transactionId).catch(() => undefined),
          };
        },
        stored: ({transaction}) => transaction,
        refresh: ({transaction}) => refreshAfter(!transaction),
      }),
  });

  const settleAfter = async (
    sent: Promise<SavedCategory>,
    ids: BankTransaction['id'][],
  ): Promise<CorrectionOutcome> => {
    setRefresh('idle');
    try {
      const {updated, undoId, undoableUntil} = await sent;
      setUndo(
        undoId && undoableUntil
          ? {kind: 'ready', undoId, ids, updated, deadline: undoDeadline(undoableUntil)}
          : {kind: 'unavailable', updated},
      );
      setPhase('idle');
      return 'saved';
    } catch (error) {
      if (isReportedElsewhere(error)) {
        setPhase('idle');
        return 'reported';
      }
      const outcome = error instanceof UnconfirmedSaveError ? 'unreachable' : 'failed';
      setPhase(outcome);
      return outcome;
    }
  };

  const save = (correction: CategoryCorrection) => {
    setPhase('saving');
    return settleAfter(sendNew(correction), correctedIds(transactionId, correction));
  };
  const check = async () => {
    if (!unconfirmed) return;
    setPhase('checking');
    return settleAfter(repeat(unconfirmed), correctedIds(transactionId, unconfirmed));
  };
  const leaveReview = () => {
    end();
    setPhase('idle');
  };

  const takeBack = async (): Promise<UndoState | undefined> => {
    if (undo.kind !== 'ready' && undo.kind !== 'failed' && undo.kind !== 'unknown')
      return undefined;
    const {undoId, ids, updated, deadline} = undo;
    const reference = {undoId, ids, updated, deadline};
    setUndo({kind: 'undoing', ...reference});
    try {
      const {skipped} = await restore.mutateAsync(reference);
      return {kind: 'done', skipped};
    } catch (error) {
      const gone =
        errorCode(error, BANK_TRANSACTION_UNDO_ERROR_CODES) ||
        (error instanceof HttpError && error.status === 404);
      const unknown = mayHaveArrived(error);
      const outcome: UndoState = gone
        ? {kind: 'gone'}
        : {kind: unknown ? 'unknown' : 'failed', ...reference};
      if (unknown) void invalidateBankDerivedData(queryClient);
      setUndo(outcome);
      return isReportedElsewhere(error) ? undefined : outcome;
    }
  };

  const reset = () => {
    if (phase === 'saving' || phase === 'checking') return;
    leaveReview();
    setRefresh('idle');
    setUndo({kind: 'none'});
  };

  return {
    phase: phase === 'idle' && writing ? 'saving' : phase,
    refresh,
    undo,
    save,
    check,
    takeBack,
    retryRefresh: () => refreshAfter(true, true),
    leaveReview,
    reset,
  };
}
