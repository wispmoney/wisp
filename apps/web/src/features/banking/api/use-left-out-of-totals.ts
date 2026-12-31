import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionLeftOutOfTotalsUpdate} from '@wisp/contracts';

import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {writeTransactions} from './transaction-writes';

export const useUpdateLeftOutOfTotals = ({savesChange = true} = {}) => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending, variables} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionLeftOutOfTotalsUpdate & {
      id: BankTransaction['id'];
      quietIfUnanswered?: boolean;
    }
  >({
    meta: {savesChange},
    mutationFn: ({id, leftOutOfTotals, quietIfUnanswered}) =>
      writeTransactions(queryClient, {
        kind: 'totals',
        ids: [id],
        send: () =>
          api.patch<BankTransaction>(
            `/bank-transactions/${id}/left-out-of-totals`,
            {leftOutOfTotals} satisfies BankTransactionLeftOutOfTotalsUpdate,
            {quietIfUnanswered},
          ),
        stored: (updated) => updated,
        refresh: () => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
      }),
  });
  return {updateLeftOutOfTotals: mutateAsync, isPending, pendingValue: variables?.leftOutOfTotals};
};
