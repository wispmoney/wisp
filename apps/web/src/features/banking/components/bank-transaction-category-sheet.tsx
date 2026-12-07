import type {BankTransactionCategory} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {SearchInput} from '@/components/shared/search-input';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {cn} from '@/utils/cn';

import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {PickerSheetContent} from './picker-sheet-content';

/**
 * The category list as a sheet from the bottom, for screens where the transaction details are a sheet too. Its search
 * box narrows the list by any part of a category's name, and takes focus only when tapped.
 */
export function BankTransactionCategorySheet({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  selected,
  onPick,
  'data-testid': testId,
}: {
  /** Opens the sheet, and takes focus back when it closes. */
  trigger: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: string;
  selected?: BankTransactionCategory | '';
  onPick: (category: BankTransactionCategory) => void;
  'data-testid'?: string;
}) {
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => onOpenChange(false));
  const [query, setQuery] = useState('');
  // Whatever closes the sheet (a pick, Escape, a swipe, the caller), the next opening starts with every category.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setQuery('');
  }
  const needle = query.trim().toLowerCase();
  const groups = groupCategories(
    PICKABLE_CATEGORIES.filter((category) =>
      formatBankTransactionCategory(category).toLowerCase().includes(needle),
    ),
  );
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <PickerSheetContent
        ref={escapeRef}
        onEscapeKeyDown={escapeToTopmost}
        // The drawer focuses nothing by itself; a keyboard starts on the saved category, or the first.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const content = event.target as HTMLElement;
          const choice =
            content.querySelector<HTMLElement>('[aria-current="true"]') ??
            content.querySelector<HTMLElement>('li button');
          choice?.focus({preventScroll: false});
        }}
        data-testid={testId}
        title={title}
        description={description}
      >
        <SearchInput
          variant='panel'
          value={query}
          onValueChange={setQuery}
          placeholder='Search categories…'
          aria-label='Search categories'
        />
        {/* A plain scroller: the drawer tells a scroll from a drag down by it. Its height holds while the list narrows. */}
        <div className='h-[78dvh] min-h-0 overflow-y-auto overscroll-contain'>
          {groups.length === 0 && (
            <p role='status' className='px-4 py-6 text-body-small text-muted-foreground'>
              No categories found.
            </p>
          )}
          <div className='grid gap-2 p-2'>
            {groups.map((group) => (
              <div key={group.label ?? 'categories'}>
                {group.label && (
                  <p aria-hidden='true' className={cn(CATEGORY_GROUP_LABEL, 'px-2 pt-2 pb-1')}>
                    {group.label}
                  </p>
                )}
                <ul aria-label={group.label ?? 'Categories'} className={CHOICE_LIST}>
                  {group.categories.map((category) => (
                    <li key={category}>
                      <button
                        type='button'
                        aria-current={selected === category ? 'true' : undefined}
                        onClick={() => onPick(category)}
                        className={cn(CHOICE_ROW, 'flex items-center gap-3')}
                      >
                        <BankTransactionCategoryIcon
                          category={category}
                          className='size-8 shrink-0'
                          iconClassName='size-4'
                        />
                        <span className='min-w-0 wrap-anywhere'>
                          {formatBankTransactionCategory(category)}
                        </span>
                        {selected === category && (
                          <Check aria-hidden='true' className='ml-auto size-4 shrink-0' />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </PickerSheetContent>
    </Drawer>
  );
}
