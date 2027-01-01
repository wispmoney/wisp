import {useMutation} from '@tanstack/react-query';
import {format} from 'date-fns';

import {notice} from '@/components/core/notice';
import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {api, wasToasted} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

export function useExportView() {
  return useMutation<void, HttpError, BankTransactionFilterParams>({
    mutationFn: (current) =>
      api.download(
        `/bank-transactions/export?${appendBankTransactionFilterParams(new URLSearchParams(), current)}`,
        `wisp-transactions-${format(new Date(), 'yyyy-MM-dd')}.csv`,
      ),
    onError: (error) => {
      if (!wasToasted(error)) notice.failure("Couldn't export these transactions. Try again.");
    },
  });
}
