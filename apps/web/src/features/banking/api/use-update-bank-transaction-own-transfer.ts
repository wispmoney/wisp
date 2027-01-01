import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionOwnTransferUpdate,
  OwnTransferOverride,
} from '@wisp/contracts';

import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {writeTransactions} from './transaction-writes';
import {bankTransactionQueryOptions} from './use-get-bank-transaction';

type UpdateBankTransactionOwnTransferInput = {
  id: BankTransaction['id'];
  override: OwnTransferOverride;
  counterpartId?: BankTransaction['id'] | null;
  quietIfUnanswered?: boolean;
};

export const OTHER_SIDE_MARKED =
  "The other side is still an own transfer. If it isn't one, change it there too.";

export const useUpdateBankTransactionOwnTransfer = ({savesChange = true} = {}) => {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation<
    BankTransaction,
    HttpError,
    UpdateBankTransactionOwnTransferInput
  >({
    meta: {savesChange},
    mutationFn: ({id, override, counterpartId, quietIfUnanswered}) =>
      writeTransactions(queryClient, {
        kind: 'transfer',
        ids: counterpartId ? [id, counterpartId] : [id],
        send: () =>
          api.patch<BankTransaction>(
            `/bank-transactions/${id}/own-transfer`,
            {override} satisfies BankTransactionOwnTransferUpdate,
            {quietIfUnanswered},
          ),
        stored: (updated) => updated,
        refresh: () => invalidateBankDerivedData(queryClient, {exceptTransactionId: id}),
      }),
  });

  const otherSideIsMarked = async (counterpartId: BankTransaction['id']) => {
    const counterpart = await queryClient.fetchQuery({
      ...bankTransactionQueryOptions(counterpartId),
      staleTime: 0,
    });
    return Boolean(counterpart.ownTransfer);
  };

  return {
    updateBankTransactionOwnTransfer: mutateAsync,
    otherSideIsMarked,
  };
};
