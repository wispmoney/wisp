import {useMutation} from '@tanstack/react-query';
import type {CreateBankRequest} from '@wisp/contracts';

import {api} from '@/utils/api';

export function useBankRequest() {
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (request: CreateBankRequest) =>
      api.post<null>('/bank-imports/bank-requests', request satisfies CreateBankRequest),
  });
  return {sendBankRequest: mutateAsync, isPending};
}
