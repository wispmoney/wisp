import {useMutation, useQueryClient} from '@tanstack/react-query';
import {BankTransaction, OwnTransferOverride} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';
import {toastRequest} from '@/utils/toast-request';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';
import {bankTransactionQueryOptions} from './use-get-bank-transaction';

type UpdateBankTransactionOwnTransferInput = {
  id: BankTransaction['id'];
  override: OwnTransferOverride;
  counterpartId?: BankTransaction['id'] | null;
};

const UNMARKED_ONE_SIDE = 'Unmarked. It counts toward income or spending again.';

export const useUpdateBankTransactionOwnTransfer = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    UpdateBankTransactionOwnTransferInput
  >({
    mutationFn: async ({id, override}) => {
      return await api.patch<BankTransaction>(`/bank-transactions/${id}/own-transfer`, {override});
    },
    onSuccess: async (updatedTransaction, {id}) => {
      queryClient.setQueryData(bankQueryKeys.transaction(id), updatedTransaction);
      await invalidateBankDerivedData(queryClient, {exceptTransactionId: id});
    },
  });

  const describeUnmarked = async (counterpartId: BankTransaction['id'] | null | undefined) => {
    if (!counterpartId) return UNMARKED_ONE_SIDE;
    try {
      const counterpart = await queryClient.fetchQuery({
        ...bankTransactionQueryOptions(counterpartId),
        staleTime: 0,
      });
      return counterpart.ownTransfer
        ? 'Unmarked. The other side is still an own transfer. Unmark it too if neither is.'
        : 'Unmarked. Both sides count toward income or spending again.';
    } catch {
      return UNMARKED_ONE_SIDE;
    }
  };

  const updateBankTransactionOwnTransfer = (input: UpdateBankTransactionOwnTransferInput) =>
    toastRequest(mutateAsync(input), {
      loading: 'Saving…',
      success: () =>
        input.override === 'MARKED'
          ? 'Marked as own transfer. It no longer counts toward income or spending.'
          : describeUnmarked(input.counterpartId),
      error: "Couldn't save the own-transfer setting. Try again.",
    });

  return {updateBankTransactionOwnTransfer, isPending};
};
