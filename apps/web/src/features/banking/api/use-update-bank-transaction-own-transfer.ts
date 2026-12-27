import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionOwnTransferUpdate,
  OwnTransferOverride,
} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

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
const UNMARKED_ONE_SIDE = 'Unmarked. It counts toward income or spending again.';

export const useUpdateBankTransactionOwnTransfer = ({savesChange = true} = {}) => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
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

  const describeUnmarked = async (counterpartId: BankTransaction['id'] | null | undefined) => {
    if (!counterpartId) return UNMARKED_ONE_SIDE;
    try {
      return (await otherSideIsMarked(counterpartId))
        ? `Unmarked. ${OTHER_SIDE_MARKED}`
        : 'Unmarked. Both sides count toward income or spending again.';
    } catch {
      return UNMARKED_ONE_SIDE;
    }
  };

  const describeOwnTransfer = ({override, counterpartId}: UpdateBankTransactionOwnTransferInput) =>
    override === 'MARKED'
      ? 'Marked as own transfer. It no longer counts toward income or spending.'
      : describeUnmarked(counterpartId);

  return {
    updateBankTransactionOwnTransfer: mutateAsync,
    otherSideIsMarked,
    describeOwnTransfer,
    isPending,
  };
};
