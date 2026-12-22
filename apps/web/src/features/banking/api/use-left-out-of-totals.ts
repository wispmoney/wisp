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
import {type AttemptScreen, useBulkCorrection} from './use-correction-attempt';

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

export const useUpdateBulkLeftOutOfTotals = (screen: AttemptScreen) =>
  useBulkCorrection<
    BankTransactionBulkLeftOutOfTotalsUpdate,
    BankTransactionBulkLeftOutOfTotalsResult
  >(
    {
      path: '/bank-transactions/bulk-left-out-of-totals',
      kind: 'totals',
      refresh: invalidateBankDerivedData,
    },
    screen,
  );
