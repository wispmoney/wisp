import {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {useLayoutEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {PickerTrigger} from '@/components/shared/picker-trigger';
import {PROPERTY_FIELD, PropertyRow} from '@/components/shared/property-list';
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
  isUncategorized,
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
  // An uncategorized row has no category to show: the owner settles it by picking one.
  const uncategorized = isUncategorized(transaction);
  const selectId = `transaction-${transaction.id}-category`;
  const statusId = `transaction-${transaction.id}-category-status`;
  const selectedCategory = uncategorized
    ? ''
    : (toBankTransactionCategory(transaction.category) ?? '');
  const statusLabel = formatBankTransactionCategoryStatus(transaction.categoryStatus);
  const sourceLabel = formatBankTransactionCategorySource(transaction.categorySource);
  const [open, setOpen] = useState(false);
  const busy = isPending || isChecking;
  const statusText = () => {
    if (isChecking) return 'Checking other transactions…';
    if (isPending) return 'Saving…';
    if (uncategorized) return 'Uncategorized';
    if (transaction.categoryWaitingUntil)
      return `Waiting until ${formatBankTransactionCompactDate(transaction.categoryWaitingUntil)}`;
    if (transaction.categoryStatus === 'COMPLETED' || transaction.categoryStatus === 'SKIPPED')
      return sourceLabel ?? statusLabel;
    return statusLabel;
  };
  // A re-check that left its old category asks the owner to act, so it gets its own line; any other state sits quietly
  // inside the field. An uncategorized row's field already asks for a category.
  const needsAction =
    !busy &&
    !uncategorized &&
    (transaction.categoryStatus === 'FAILED' ||
      (transaction.categoryStatus === 'SKIPPED' && !sourceLabel));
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
      return (
        <BankTransactionCategoryOption
          category={selectedCategory}
          tileClassName='-ml-0.75 size-5'
        />
      );
    if (uncategorized)
      return <span className='truncate text-muted-foreground'>Choose a category</span>;
    return (
      <span className='inline-flex min-w-0 items-center gap-2 text-muted-foreground'>
        <BankTransactionCategoryIcon category={null} className='size-5' />
        <span className='truncate'>{formatBankTransactionCategory(transaction.category)}</span>
      </span>
    );
  };
  const trigger = (
    <PickerTrigger
      variant='quiet'
      id={selectId}
      aria-expanded={open}
      aria-label='Transaction category'
      aria-describedby={statusId}
      busy={busy}
      className={cn(uncategorized && 'border-warning')}
    >
      {triggerValue()}
      {(!uncategorized || busy) && !needsAction && <FieldHint text={statusText()} />}
    </PickerTrigger>
  );

  return (
    <PropertyRow
      label='Category'
      htmlFor={selectId}
      align='start'
      data-testid='bank-transaction-category-control'
    >
      <div className={PROPERTY_FIELD}>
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
          className={
            needsAction ? 'mt-1 block px-3.25 text-label text-muted-foreground' : 'sr-only'
          }
        >
          {statusText()}
        </span>
      </div>
    </PropertyRow>
  );
}

const SHORT_HINTS: Record<string, string> = {
  'Suggested by AI': 'AI',
  'From your history': 'History',
  'Checking other transactions…': 'Checking…',
  'Category not applicable': 'Not applicable',
};

const HINT = 'text-label whitespace-nowrap text-muted-foreground after:content-[attr(data-text)]';

/**
 * The category's source in the field's free space: whole, in short, or left out, never cut. Drawn as generated content,
 * so the field's text stays its category; the status line under the field says it to assistive tech.
 */
function FieldHint({text}: {text: string}) {
  const short = text.startsWith('Waiting until') ? 'Waiting' : (SHORT_HINTS[text] ?? text);
  const room = useRef<HTMLSpanElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  const brief = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);
  useLayoutEffect(() => {
    const space = room.current!;
    const fit = () => {
      const width = space.clientWidth;
      if (whole.current!.offsetWidth <= width) setShown(text);
      else if (brief.current!.offsetWidth <= width) setShown(short);
      else setShown('');
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(space);
    return () => observer.disconnect();
  }, [text, short]);
  return (
    <span
      ref={room}
      aria-hidden='true'
      className='relative flex min-w-0 flex-1 justify-end overflow-hidden'
    >
      <span className={HINT} data-text={shown} data-testid='category-field-hint' />
      <span ref={whole} className={cn(HINT, 'invisible absolute')} data-text={text} />
      <span ref={brief} className={cn(HINT, 'invisible absolute')} data-text={short} />
    </span>
  );
}
