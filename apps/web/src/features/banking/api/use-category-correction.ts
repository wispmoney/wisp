import {type QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNDO_ERROR_CODES,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryImpact,
  type BankTransactionUndoReference,
  type BankTransactionUndoResult,
} from '@wisp/contracts';
import {useState} from 'react';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {NetworkError, api, errorCode} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';
import {matchesBankTransactionFilters} from './use-update-bank-transaction-category';

export const categoryImpactQueryOptions = (
  id: BankTransaction['id'],
  category: BankTransactionCategory,
) => ({
  queryKey: [...bankQueryKeys.transaction(id), 'category-impact', category] as const,
  queryFn: () =>
    api.get<BankTransactionCategoryImpact>(
      `/bank-transactions/${id}/category-impact?${new URLSearchParams({category})}`,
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
export type RefreshState = 'idle' | 'refreshing' | 'failed';
export type UndoState =
  | {kind: 'none'}
  | {kind: 'ready'; undoId: string}
  | {kind: 'undoing'; undoId: string}
  | {kind: 'failed'; undoId: string}
  | {kind: 'done'; skipped: number}
  | {kind: 'gone'};

type Correction = {
  category: BankTransactionCategory;
  applyToTransactionIds: BankTransaction['id'][];
};

function refreshEverything(queryClient: QueryClient, exceptTransactionId: string) {
  const fresh = {throwOnError: true};
  return Promise.all([
    queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root}, fresh),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot}, fresh),
    queryClient.invalidateQueries(
      {
        queryKey: bankQueryKeys.transactionRoot,
        predicate: ({queryKey}) => queryKey[1] !== exceptTransactionId,
      },
      fresh,
    ),
    queryClient.invalidateQueries({queryKey: recurringQueryKeys.root}, fresh),
    queryClient.invalidateQueries({queryKey: merchantQueryKeys.root}, fresh),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.reportingCurrency}, fresh),
  ]);
}

const arrived = (stored: BankTransaction, category: BankTransactionCategory) =>
  stored.category === category && stored.categorySource === 'MANUAL';

export function useCategoryCorrection(transactionId: BankTransaction['id']) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<CorrectionPhase>('idle');
  const [refresh, setRefresh] = useState<RefreshState>('idle');
  const [undo, setUndo] = useState<UndoState>({kind: 'none'});

  const show = (updated: BankTransaction) => {
    queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
    replaceListedTransaction(queryClient, updated, (filters) =>
      matchesBankTransactionFilters(updated, filters),
    );
  };

  const refreshAfter = async () => {
    setRefresh('refreshing');
    try {
      await refreshEverything(queryClient, transactionId);
      setRefresh('idle');
    } catch {
      setRefresh('failed');
    }
  };

  const accept = (updated: BankTransaction & BankTransactionUndoReference) => {
    const {undoId, ...transaction} = updated;
    show(transaction);
    setUndo(undoId ? {kind: 'ready', undoId} : {kind: 'none'});
    setPhase('idle');
    void refreshAfter();
    return true;
  };

  const check = async (category: BankTransactionCategory) => {
    setPhase('checking');
    try {
      const stored = await api.get<BankTransaction>(`/bank-transactions/${transactionId}`);
      if (arrived(stored, category)) return accept(stored);
      setPhase('failed');
    } catch {
      setPhase('unreachable');
    }
    return false;
  };

  const save = async ({category, applyToTransactionIds}: Correction) => {
    setPhase('saving');
    setRefresh('idle');
    try {
      return accept(
        await api.patch<BankTransaction & BankTransactionUndoReference>(
          `/bank-transactions/${transactionId}/category`,
          {category, applyToTransactionIds},
          {quiet: true},
        ),
      );
    } catch (error) {
      if (error instanceof NetworkError) return check(category);
      setPhase('failed');
      return false;
    }
  };

  const takeBack = async () => {
    if (undo.kind !== 'ready' && undo.kind !== 'failed') return;
    const {undoId} = undo;
    setUndo({kind: 'undoing', undoId});
    try {
      const result = await api.post<BankTransactionUndoResult>(
        `/bank-transactions/undo/${undoId}`,
        undefined,
        {quiet: true},
      );
      setUndo({kind: 'done', skipped: result.skipped});
    } catch (error) {
      setUndo(
        errorCode(error, BANK_TRANSACTION_UNDO_ERROR_CODES)
          ? {kind: 'gone'}
          : {kind: 'failed', undoId},
      );
      return;
    }
    try {
      const stored = await api.get<BankTransaction>(`/bank-transactions/${transactionId}`);
      show(stored);
    } catch {
      setRefresh('failed');
      return;
    }
    void refreshAfter();
  };

  const reset = () => {
    setPhase('idle');
    setRefresh('idle');
    setUndo({kind: 'none'});
  };

  return {
    phase,
    refresh,
    undo,
    save,
    check,
    takeBack,
    retryRefresh: refreshAfter,
    settle: () => setPhase('idle'),
    reset,
  };
}
