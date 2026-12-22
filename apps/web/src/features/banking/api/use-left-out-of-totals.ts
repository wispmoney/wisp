import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionBulkLeftOutOfTotalsResult,
  BankTransactionBulkLeftOutOfTotalsUpdate,
  BankTransactionLeftOutOfTotalsUpdate,
} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {writeTransactions} from './transaction-writes';

export const useUpdateLeftOutOfTotals = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending, variables} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionLeftOutOfTotalsUpdate & {id: BankTransaction['id']}
  >({
    mutationFn: ({id, leftOutOfTotals}) =>
      writeTransactions(queryClient, {
        kind: 'totals',
        ids: [id],
        send: () =>
          api.patch<BankTransaction>(`/bank-transactions/${id}/left-out-of-totals`, {
            leftOutOfTotals,
          } satisfies BankTransactionLeftOutOfTotalsUpdate),
        stored: (updated) => updated,
        refresh: () => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
      }),
  });
  return {updateLeftOutOfTotals: mutateAsync, isPending, pendingValue: variables?.leftOutOfTotals};
};

export const useUpdateBulkLeftOutOfTotals = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransactionBulkLeftOutOfTotalsResult,
    HttpError,
    BankTransactionBulkLeftOutOfTotalsUpdate
  >({
    mutationFn: (body) =>
      writeTransactions(queryClient, {
        kind: 'totals',
        ids: body.transactionIds ?? 'any',
        send: () =>
          api.patch<BankTransactionBulkLeftOutOfTotalsResult>(
            '/bank-transactions/bulk-left-out-of-totals',
            body,
          ),
      }),
    onSuccess: () => invalidateBankDerivedData(queryClient),
  });
  return {updateBulkLeftOutOfTotals: mutateAsync, isPending};
};
