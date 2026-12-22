import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNDO_ERROR_CODES,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryImpact,
  type BankTransactionCategoryImpactQuery,
  type BankTransactionCategoryUpdate,
  type BankTransactionCategoryUpdateResult,
  type BankTransactionUndoResult,
} from '@wisp/contracts';
import {useState} from 'react';

import {
  HttpError,
  NetworkError,
  SessionChangedError,
  api,
  errorCode,
  isAuthError,
  isReportedElsewhere,
} from '@/utils/api';

import {invalidateBankDerivedData, refreshBankDerivedData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';
import {useIsWritingTransaction, writeTransactions} from './transaction-writes';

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
type UndoReference = {undoId: string; ids: BankTransaction['id'][]};
export type UndoState =
  | {kind: 'none'}
  | ({kind: 'ready'} & UndoReference)
  | ({kind: 'undoing'} & UndoReference)
  | ({kind: 'failed'} & UndoReference)
  | ({kind: 'unknown'} & UndoReference)
  | {kind: 'done'; skipped: number}
  | {kind: 'gone'};

type Correction = Required<BankTransactionCategoryUpdate>;
type Saved = {kind: 'saved'; transaction: BankTransaction; undoId?: string};
type Outcome = Saved | {kind: 'failed'} | {kind: 'unreachable'};
type TakenBack = BankTransactionUndoResult & {transaction?: BankTransaction};

const arrived = (stored: BankTransaction, category: BankTransactionCategory) =>
  stored.category === category && stored.categorySource === 'MANUAL';

const mayHaveArrived = (error: unknown) =>
  !(error instanceof SessionChangedError) &&
  (error instanceof NetworkError || !(error instanceof HttpError) || error.status >= 500);

const read = (id: BankTransaction['id']) => api.get<BankTransaction>(`/bank-transactions/${id}`);

async function readBack(id: BankTransaction['id'], category: BankTransactionCategory) {
  try {
    const transaction = await read(id);
    return arrived(transaction, category)
      ? ({kind: 'saved', transaction} as const)
      : ({kind: 'failed'} as const);
  } catch (error) {
    if (isReportedElsewhere(error)) throw error;
    return {kind: 'unreachable'} as const;
  }
}

export function useCategoryCorrection(transactionId: BankTransaction['id']) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<CorrectionPhase>('idle');
  const [refresh, setRefresh] = useState<RefreshState>('idle');
  const [undo, setUndo] = useState<UndoState>({kind: 'none'});
  const writing = useIsWritingTransaction('category', transactionId);

  const refreshAfter = async (includingOpen = false, retry = false) => {
    setRefresh(retry ? 'retrying' : 'refreshing');
    const outcome = await refreshBankDerivedData(queryClient, {
      exceptTransactionId: includingOpen ? undefined : transactionId,
    });
    setRefresh(outcome === 'failed' ? 'failed' : 'idle');
  };

  const correct = useMutation({
    mutationFn: ({correction, send}: {correction: Correction; send: () => Promise<Outcome>}) =>
      writeTransactions(queryClient, {
        kind: 'category',
        ids: [transactionId, ...correction.applyToTransactionIds],
        send,
        stored: (outcome) => (outcome.kind === 'saved' ? outcome.transaction : undefined),
        refresh: (outcome) => outcome.kind === 'saved' && refreshAfter(),
      }),
  });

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

  const finish = async (
    correction: Correction,
    send: () => Promise<Outcome>,
  ): Promise<CorrectionOutcome> => {
    try {
      const outcome = await correct.mutateAsync({correction, send});
      if (outcome.kind !== 'saved') {
        setPhase(outcome.kind);
        return outcome.kind;
      }
      const ids = [transactionId, ...correction.applyToTransactionIds];
      setUndo(outcome.undoId ? {kind: 'ready', undoId: outcome.undoId, ids} : {kind: 'none'});
      setPhase('idle');
      return 'saved';
    } catch (error) {
      const outcome = isReportedElsewhere(error) ? 'reported' : 'failed';
      setPhase(outcome === 'failed' ? 'failed' : 'idle');
      return outcome;
    }
  };

  const check = (correction: Correction) => {
    setPhase('checking');
    return finish(correction, () => readBack(transactionId, correction.category));
  };

  const save = (correction: Correction) => {
    setPhase('saving');
    setRefresh('idle');
    return finish(correction, async () => {
      try {
        const {undoId, ...transaction} = await api.patch<BankTransactionCategoryUpdateResult>(
          `/bank-transactions/${transactionId}/category`,
          correction satisfies BankTransactionCategoryUpdate,
          {quiet: true},
        );
        return {kind: 'saved', transaction, undoId};
      } catch (error) {
        if (isAuthError(error) || !mayHaveArrived(error)) throw error;
        setPhase('checking');
        return readBack(transactionId, correction.category);
      }
    });
  };

  const takeBack = async (): Promise<UndoState | undefined> => {
    if (undo.kind !== 'ready' && undo.kind !== 'failed' && undo.kind !== 'unknown')
      return undefined;
    const {undoId, ids} = undo;
    setUndo({kind: 'undoing', undoId, ids});
    try {
      const {skipped} = await restore.mutateAsync({undoId, ids});
      return {kind: 'done', skipped};
    } catch (error) {
      const gone =
        errorCode(error, BANK_TRANSACTION_UNDO_ERROR_CODES) ||
        (error instanceof HttpError && error.status === 404);
      const unknown = !isAuthError(error) && mayHaveArrived(error);
      const outcome: UndoState = gone
        ? {kind: 'gone'}
        : {kind: unknown ? 'unknown' : 'failed', undoId, ids};
      if (unknown) void invalidateBankDerivedData(queryClient);
      setUndo(outcome);
      return isReportedElsewhere(error) ? undefined : outcome;
    }
  };

  const reset = () => {
    if (phase === 'saving' || phase === 'checking') return;
    setPhase('idle');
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
    settle: () => setPhase('idle'),
    reset,
  };
}
