import {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {Check, ChevronDown} from 'lucide-react';
import {useState} from 'react';
import {toast} from 'sonner';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {usePreviewBankTransactionCategory} from '../api/use-preview-bank-transaction-category';
import {useUpdateBankTransactionCategory} from '../api/use-update-bank-transaction-category';
import {
  BANK_TRANSACTION_CATEGORY_META,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {
  formatBankTransactionCategory,
  formatBankTransactionCategorySource,
  formatBankTransactionCategoryStatus,
  isBankTransactionCategory,
  isToCheck,
  toBankTransactionCategory,
} from '../utils/formatters';
import {useStartCategoryDraft} from './bank-transaction-category-draft';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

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
            toast.error('Category changes could not be previewed. Nothing was saved. Try again.');
          }
        },
      },
    );
  };

  return (
    <div className='col-span-2 min-w-0' data-testid='bank-transaction-category-control'>
      <dt className='flex items-center justify-between gap-3 text-body-small font-medium text-muted-foreground'>
        <label htmlFor={selectId} className='shrink-0'>
          Transaction category
        </label>
        <span
          id={statusId}
          role='status'
          aria-live='polite'
          data-testid='bank-transaction-category-status'
          className='text-right font-normal'
        >
          {isChecking
            ? 'Checking other transactions…'
            : isPending
              ? 'Saving…'
              : toCheck
                ? 'To check'
                : transaction.categoryStatus === 'COMPLETED'
                  ? (sourceLabel ?? statusLabel)
                  : statusLabel}
        </span>
      </dt>
      <dd className='mt-2'>
        {/* A field that opens a searchable list, as the filters' pickers do. */}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type='button'
              id={selectId}
              role='combobox'
              aria-expanded={open}
              aria-label='Transaction category'
              aria-describedby={statusId}
              disabled={busy}
              className='group flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-body hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-ring'
            >
              {selectedCategory ? (
                <BankTransactionCategoryOption category={selectedCategory} />
              ) : (
                <span className='truncate text-muted-foreground'>
                  {toCheck
                    ? 'Pick a category'
                    : formatBankTransactionCategory(transaction.category)}
                </span>
              )}
              <ChevronDown
                aria-hidden='true'
                className='size-4 shrink-0 opacity-50 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none'
              />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align='start'
            className='w-(--radix-popover-trigger-width) min-w-64 p-0'
            // A phone keeps its keyboard closed until the search is tapped.
            onOpenAutoFocus={(event) => {
              if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
            }}
          >
            <Command className='bg-transparent'>
              <CommandInput placeholder='Search categories...' />
              <CommandList className='max-h-72'>
                <CommandEmpty>No categories found.</CommandEmpty>
                {groupCategories(PICKABLE_CATEGORIES).map((group) => (
                  <CommandGroup
                    key={group.label ?? 'categories'}
                    heading={group.label ?? undefined}
                  >
                    {group.categories.map((category) => (
                      <CommandItem
                        key={category}
                        value={BANK_TRANSACTION_CATEGORY_META[category].label}
                        onSelect={() => {
                          setOpen(false);
                          if (category !== selectedCategory) handleValueChange(category);
                        }}
                      >
                        <BankTransactionCategoryOption category={category} />
                        <Check
                          aria-hidden='true'
                          className={cn(
                            'ml-auto',
                            category === selectedCategory ? 'opacity-100' : 'opacity-0',
                          )}
                        />
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </dd>
    </div>
  );
}

export function BankTransactionCategoryOption({category}: {category: BankTransactionCategory}) {
  return (
    <span className='inline-flex min-w-0 items-center gap-2'>
      <BankTransactionCategoryIcon category={category} />
      <span className='truncate'>{BANK_TRANSACTION_CATEGORY_META[category].label}</span>
    </span>
  );
}
