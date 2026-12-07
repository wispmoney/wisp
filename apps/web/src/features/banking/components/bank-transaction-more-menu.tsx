import {useMutation} from '@tanstack/react-query';
import {format} from 'date-fns';
import {Download, Ellipsis, ListChecks} from 'lucide-react';
import {toast} from 'sonner';

import {Button} from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {HttpError, api, wasToasted} from '@/utils/api';

import {appendBankTransactionFilterParams} from '../api/bank-transaction-filter-params';
import type {BankTransactionFilterParams} from '../types/bank-transaction';

/**
 * What the list offers beyond search, filters and order: Export this view downloads the rows the list's filters match
 * as Wisp's own CSV, which imports again, and Select starts picking rows where there is no pointer to hover with.
 */
export function BankTransactionMoreMenu({
  filters,
  onSelect,
}: {
  filters: BankTransactionFilterParams;
  /** Starts Select mode; left out where rows are picked from their own checkboxes. */
  onSelect?: () => void;
}) {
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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant='ghost' size='icon' className='shrink-0' aria-label='More'>
          <Ellipsis aria-hidden='true' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-52'>
        <DropdownMenuItem
          disabled={exportView.isPending}
          onSelect={() => exportView.mutate(filters)}
          data-testid='export-view-button'
        >
          <Download aria-hidden='true' />
          Export this view
        </DropdownMenuItem>
        {onSelect && (
          <DropdownMenuItem onSelect={onSelect}>
            <ListChecks aria-hidden='true' />
            Select
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
