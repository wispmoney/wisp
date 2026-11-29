import {useQuery} from '@tanstack/react-query';
import type {BankTransactionOwnTransferRecognition} from '@wisp/contracts';

import {api} from '@/utils/api';

import {bankQueryKeys} from './query-keys';

/**
 * Whether automatic recognition alone counts the payment as an own transfer, whatever the owner chose. Under the
 * transaction's key, so any change to the owner's history refetches it.
 */
export function useGetOwnTransferRecognition(id: string, {enabled}: {enabled: boolean}) {
  return useQuery({
    queryKey: [...bankQueryKeys.transaction(id), 'own-transfer'],
    queryFn: () =>
      api.get<BankTransactionOwnTransferRecognition>(`/bank-transactions/${id}/own-transfer`),
    enabled,
    retry: false,
  });
}
