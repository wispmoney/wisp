import {useIsMutating, useMutation} from '@tanstack/react-query';
import type {CreateBankRequest} from '@wisp/contracts';

import {api} from '@/utils/api';

const BANK_REQUEST = ['bank-request'] as const;

export const useIsTellingBank = () => useIsMutating({mutationKey: BANK_REQUEST}) > 0;

export function useBankRequest() {
  const {mutateAsync, isPending} = useMutation({
    mutationKey: BANK_REQUEST,
    mutationFn: (request: CreateBankRequest) =>
      api.post<null>('/bank-imports/bank-requests', request satisfies CreateBankRequest, {
        failsInPlace: true,
      }),
  });
  return {sendBankRequest: mutateAsync, isPending};
}
