import {useIsMutating, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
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
import {useRef, useState} from 'react';

import {HttpError, NetworkError, api, errorCode, isAuthError, wasToasted} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';
import {matchesBankTransactionFilters} from './use-update-bank-transaction-category';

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
export type RefreshState = 'idle' | 'refreshing' | 'retrying' | 'failed';
export type UndoState =
  | {kind: 'none'}
  | {kind: 'ready'; undoId: string; changed: number}
  | {kind: 'undoing'; undoId: string}
  | {kind: 'failed'; undoId: string}
  | {kind: 'done'; skipped: number}
  | {kind: 'gone'};

type Correction = Required<BankTransactionCategoryUpdate>;

const arrived = (stored: BankTransaction, category: BankTransactionCategory) =>
  stored.category === category && stored.categorySource === 'MANUAL';

export function useCategoryCorrection(transactionId: BankTransaction['id']) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<CorrectionPhase>('idle');
  const [refresh, setRefresh] = useState<RefreshState>('idle');
  const [undo, setUndo] = useState<UndoState>({kind: 'none'});
  const saves = useRef(0);
  const mutationKey = [...bankQueryKeys.transaction(transactionId), 'correction'];
  const writing = useIsMutating({mutationKey}) > 0;
  const patch = useMutation({
    mutationKey,
    mutationFn: (body: BankTransactionCategoryUpdate) =>
      api.patch<BankTransactionCategoryUpdateResult>(
        `/bank-transactions/${transactionId}/category`,
        body,
        {quiet: true},
      ),
  });
  const restore = useMutation({
    mutationKey,
    mutationFn: (undoId: string) =>
      api.post<BankTransactionUndoResult>(`/bank-transactions/undo/${undoId}`, undefined, {
        quiet: true,
      }),
  });

  const show = async (updated: BankTransaction) => {
    await queryClient.cancelQueries({queryKey: bankQueryKeys.transaction(updated.id), exact: true});
    queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
    replaceListedTransaction(queryClient, updated, (filters) =>
      matchesBankTransactionFilters(updated, filters),
    );
  };

  const refreshAfter = async (includingOpen = false, retry = false) => {
    setRefresh(retry ? 'retrying' : 'refreshing');
    try {
      await invalidateBankDerivedData(queryClient, {
        exceptTransactionId: includingOpen ? undefined : transactionId,
        throwOnError: true,
      });
      setRefresh('idle');
    } catch {
      setRefresh('failed');
    }
  };

  const accept = async (updated: BankTransactionCategoryUpdateResult, changed: number) => {
    const {undoId, ...transaction} = updated;
    await show(transaction);
    setUndo(undoId ? {kind: 'ready', undoId, changed} : {kind: 'none'});
    setPhase('idle');
    void refreshAfter();
    return true;
  };

  const check = async ({category, applyToTransactionIds}: Correction) => {
    setPhase('checking');
    try {
      const stored = await api.get<BankTransaction>(`/bank-transactions/${transactionId}`);
      if (arrived(stored, category)) return accept(stored, 1 + applyToTransactionIds.length);
      setPhase('failed');
    } catch {
      setPhase('unreachable');
    }
    return false;
  };

  const save = async ({category, applyToTransactionIds}: Correction) => {
    saves.current += 1;
    setPhase('saving');
    setRefresh('idle');
    try {
      const body = {category, applyToTransactionIds} satisfies BankTransactionCategoryUpdate;
      return accept(await patch.mutateAsync(body), 1 + applyToTransactionIds.length);
    } catch (error) {
      if (isAuthError(error)) {
        setPhase('idle');
        return false;
      }
      if (error instanceof NetworkError || !(error instanceof HttpError) || error.status >= 500)
        return check({category, applyToTransactionIds});
      setPhase(wasToasted(error) ? 'idle' : 'failed');
      return false;
    }
  };

  const takeBack = async () => {
    if (undo.kind !== 'ready' && undo.kind !== 'failed') return;
    const {undoId} = undo;
    const startedAfter = saves.current;
    setUndo({kind: 'undoing', undoId});
    try {
      const result = await restore.mutateAsync(undoId);
      setUndo({kind: 'done', skipped: result.skipped});
    } catch (error) {
      const gone =
        errorCode(error, BANK_TRANSACTION_UNDO_ERROR_CODES) ||
        (error instanceof HttpError && error.status === 404);
      setUndo(gone ? {kind: 'gone'} : {kind: 'failed', undoId});
      return;
    }
    try {
      const stored = await api.get<BankTransaction>(`/bank-transactions/${transactionId}`);
      if (saves.current !== startedAfter) return;
      await show(stored);
    } catch {
      void refreshAfter(true);
      return;
    }
    void refreshAfter();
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
