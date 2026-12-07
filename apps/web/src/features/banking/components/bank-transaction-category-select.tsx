import {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';
import {useState} from 'react';
import {toast} from 'sonner';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {PropertyRow} from '@/components/shared/property-list';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {useHasRail} from '@/hooks/use-has-rail';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {usePreviewBankTransactionCategory} from '../api/use-preview-bank-transaction-category';
import {useUpdateBankTransactionCategory} from '../api/use-update-bank-transaction-category';
import {
  formatBankTransactionCategory,
  formatBankTransactionCategorySource,
  formatBankTransactionCategoryStatus,
  formatBankTransactionCompactDate,
  isBankTransactionCategory,
  isToCheck,
  toBankTransactionCategory,
} from '../utils/formatters';
import {
  BankTransactionCategoryCommand,
  BankTransactionCategoryOption,
} from './bank-transaction-category-command';
import {useStartCategoryDraft} from './bank-transaction-category-draft';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {BankTransactionCategorySheet} from './bank-transaction-category-sheet';

type BankTransactionCategorySelectProps = {
  transaction: BankTransaction;
};

export function BankTransactionCategorySelect({transaction}: BankTransactionCategorySelectProps) {
  const {updateBankTransactionCategory, isPending} = useUpdateBankTransactionCategory();
  const {previewBankTransactionCategory, isPending: isChecking} =
    usePreviewBankTransactionCategory();
  const startDraft = useStartCategoryDraft();
  // A row to check has no category to show: the owner checks it by picking one.
  const toCheck = isToCheck(transaction);
  const selectId = `transaction-${transaction.id}-category`;
  const statusId = `transaction-${transaction.id}-category-status`;
  const selectedCategory = toCheck ? '' : (toBankTransactionCategory(transaction.category) ?? '');
  const statusLabel = formatBankTransactionCategoryStatus(transaction.categoryStatus);
  const sourceLabel = formatBankTransactionCategorySource(transaction.categorySource);
  const [open, setOpen] = useState(false);
  const busy = isPending || isChecking;
  const statusText = () => {
    if (isChecking) return 'Checking other transactions…';
    if (isPending) return 'Saving…';
    if (toCheck) return 'To check';
    if (transaction.categoryWaitingUntil)
      return `Waiting until ${formatBankTransactionCompactDate(transaction.categoryWaitingUntil)}`;
    if (transaction.categoryStatus === 'COMPLETED' || transaction.categoryStatus === 'SKIPPED')
      return sourceLabel ?? statusLabel;
    return statusLabel;
  };
  const sheet = !useHasRail();

  const save = async (category: BankTransactionCategory) => {
    try {
      await updateBankTransactionCategory({
        id: transaction.id,
        category,
        applyToTransactionIds: [],
      });
    } catch {
      // The mutation toast reports the error.
    }
  };

  const handleValueChange = (value: string) => {
    if (!isBankTransactionCategory(value)) return;
    previewBankTransactionCategory(
      {id: transaction.id, category: value},
      {
        onSuccess: (impact) => {
          if (impact.transactions.length > 0) startDraft({category: value, impact});
          else void save(value);
        },
        onError: (error) => {
          if (!wasToasted(error)) {
            toast.error("Couldn't preview the category changes. Nothing was saved. Try again.", {
              description: rateLimitDescription(error),
            });
          }
        },
      },
    );
  };

  const pick = (category: BankTransactionCategory) => {
    setOpen(false);
    if (category !== selectedCategory) handleValueChange(category);
  };
  const triggerValue = () => {
    if (selectedCategory)
      return <BankTransactionCategoryOption category={selectedCategory} tileClassName='size-5' />;
    if (toCheck) return <span className='truncate text-muted-foreground'>Choose a category</span>;
    return (
      <span className='inline-flex min-w-0 items-center gap-2 text-muted-foreground'>
        <BankTransactionCategoryIcon category={null} className='size-5' />
        <span className='truncate'>{formatBankTransactionCategory(transaction.category)}</span>
      </span>
    );
  };
  const trigger = (
    <button
      type='button'
      id={selectId}
      role='combobox'
      aria-expanded={open}
      aria-label='Transaction category'
      aria-describedby={statusId}
      // Kept focusable while it saves, so focus can come back to it when the list closes.
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
      }}
      className={cn(
        'group flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-muted px-3 text-left text-body hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50 data-[state=open]:border-ring max-sm:min-h-11 pointer-coarse:min-h-11',
        toCheck ? 'border-warning' : 'border-transparent',
      )}
    >
      {triggerValue()}

      <ChevronDown
        aria-hidden='true'
        className='size-4 shrink-0 opacity-50 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none'
      />
    </button>
  );

  return (
    <PropertyRow
      label='Category'
      htmlFor={selectId}
      align='start'
      data-testid='bank-transaction-category-control'
    >
      <>
        {sheet ? (
          <BankTransactionCategorySheet
            trigger={trigger}
            open={open}
            onOpenChange={setOpen}
            data-testid='category-sheet'
            title='Transaction category'
            description='Choose the category for this transaction'
            selected={selectedCategory}
            onPick={pick}
          />
        ) : (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent
              align='start'
              className='w-(--radix-popover-trigger-width) min-w-64 p-0'
              // A phone keeps its keyboard closed until the search is tapped.
              onOpenAutoFocus={(event) => {
                if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
              }}
            >
              <BankTransactionCategoryCommand selected={selectedCategory} onPick={pick} />
            </PopoverContent>
          </Popover>
        )}
        <span
          id={statusId}
          role='status'
          aria-live='polite'
          data-testid='bank-transaction-category-status'
          className={cn(
            'mt-1 block px-3 text-label',
            toCheck && !busy ? 'font-medium text-warning' : 'text-muted-foreground',
          )}
        >
          {statusText()}
        </span>
      </>
    </PropertyRow>
  );
}
