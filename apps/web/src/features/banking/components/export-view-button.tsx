import {useMutation} from '@tanstack/react-query';
import {format} from 'date-fns';
import {Download} from 'lucide-react';
import {toast} from 'sonner';

import {Button} from '@/components/ui/button';
import {HttpError, api, wasToasted} from '@/utils/api';

import {appendBankTransactionFilterParams} from '../api/bank-transaction-filter-params';
import type {BankTransactionFilterParams} from '../types/bank-transaction';

/** Downloads the rows the list's filters match as Wisp's own CSV, which imports again. */
export function ExportViewButton({filters}: {filters: BankTransactionFilterParams}) {
  const exportView = useMutation<void, HttpError, BankTransactionFilterParams>({
    mutationFn: (current) =>
      api.download(
        `/bank-transactions/export?${appendBankTransactionFilterParams(new URLSearchParams(), current)}`,
        `wisp-transactions-${format(new Date(), 'yyyy-MM-dd')}.csv`,
      ),
    onError: (error) => {
      if (!wasToasted(error)) toast.error("Couldn't export these transactions. Try again.");
    },
  });

  return (
    <Button
      variant='outline'
      size='sm'
      className='size-12 shrink-0 sm:size-8'
      disabled={exportView.isPending}
      onClick={() => exportView.mutate(filters)}
      aria-label='Export this view'
      title='Export this view'
      data-testid='export-view-button'
    >
      <Download aria-hidden='true' />
    </Button>
  );
}
