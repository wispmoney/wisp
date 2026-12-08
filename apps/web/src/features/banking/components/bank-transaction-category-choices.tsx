import type {BankTransactionCategory} from '@wisp/contracts';
import {Check, LoaderCircle} from 'lucide-react';
import {useEffect, useState} from 'react';

import {SearchInput} from '@/components/shared/search-input';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';

import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

const GROUP_LABEL = cn(CATEGORY_GROUP_LABEL, 'px-2 pt-2 pb-1');

/**
 * Every category the owner can pick, one per row under a search box that narrows them by any part of a name. The
 * search box takes focus only when tapped.
 */
export function BankTransactionCategoryChoices({
  selected,
  onPick,
  suggested = [],
  suggestionKeys = false,
  incomeFirst = false,
  pending,
  disabled = false,
  scroller,
  className,
}: {
  selected?: BankTransactionCategory | '' | null;
  onPick: (category: BankTransactionCategory) => void;
  /** Likely categories, most likely first, listed above the rest until the owner searches. */
  suggested?: readonly BankTransactionCategory[];
  /** The 1, 2 and 3 keys pick the suggestion at that place while the suggestions show. */
  suggestionKeys?: boolean;
  /** Lists the income categories before the everyday ones. */
  incomeFirst?: boolean;
  /** The row whose pick is being worked on: it shows the wait in its icon's place. */
  pending?: BankTransactionCategory | null;
  disabled?: boolean;
  /** `native` inside a drawer or a full-screen phone sheet, which need the browser's own scroller. */
  scroller: 'native' | 'area';
  /** Sizes the scrolling list. */
  className?: string;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const everyday = groupCategories(
    PICKABLE_CATEGORIES.filter((category) =>
      formatBankTransactionCategory(category).toLowerCase().includes(needle),
    ),
  );
  const groups = incomeFirst
    ? [...everyday.filter((group) => group.label), ...everyday.filter((group) => !group.label)]
    : everyday;
  const likely = needle ? [] : suggested;

  useEffect(() => {
    if (!suggestionKeys || disabled || likely.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey)
        return;
      if ((event.target as Element | null)?.closest('input, textarea, select, [role="menu"]'))
        return;
      const pick = likely[Number(event.key) - 1];
      if (!pick) return;
      event.preventDefault();
      onPick(pick);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const rows = (categories: readonly BankTransactionCategory[], label: string, keys = false) => (
    <ul aria-label={label} className={CHOICE_LIST}>
      {categories.map((category, index) => (
        <li key={category}>
          <button
            type='button'
            disabled={disabled}
            aria-current={selected === category ? 'true' : undefined}
            aria-keyshortcuts={keys && suggestionKeys ? String(index + 1) : undefined}
            onClick={() => onPick(category)}
            className={cn(CHOICE_ROW, 'flex items-center gap-3')}
          >
            {pending === category ? (
              <span className='grid size-8 shrink-0 place-items-center'>
                <LoaderCircle
                  aria-hidden='true'
                  className='size-4 animate-spin text-muted-foreground'
                />
              </span>
            ) : (
              <BankTransactionCategoryIcon
                category={category}
                className='size-8 shrink-0'
                iconClassName='size-4'
              />
            )}
            <span className='min-w-0 wrap-anywhere'>{formatBankTransactionCategory(category)}</span>
            {selected === category && (
              <Check aria-hidden='true' className='ml-auto size-4 shrink-0' />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
  const list = (
    <>
      {groups.length === 0 && (
        <p role='status' className='px-4 py-6 text-body-small text-muted-foreground'>
          No categories found.
        </p>
      )}
      <div className='grid gap-2 p-2'>
        {likely.length > 0 && (
          <div>
            <p aria-hidden='true' className={GROUP_LABEL}>
              Suggested
            </p>
            {rows(likely, 'Suggested', true)}
          </div>
        )}
        {groups.map((group, index) => {
          const label = group.label ?? (likely.length > 0 && index === 0 ? 'All categories' : null);
          return (
            <div key={group.label ?? 'categories'}>
              {label && (
                <p aria-hidden='true' className={GROUP_LABEL}>
                  {label}
                </p>
              )}
              {rows(group.categories, group.label ?? 'Categories')}
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <>
      <SearchInput
        variant='panel'
        value={query}
        onValueChange={setQuery}
        placeholder='Search categories…'
        aria-label='Search categories'
      />
      {scroller === 'area' ? (
        <ScrollArea type='auto' className={className}>
          {list}
        </ScrollArea>
      ) : (
        <div className={cn('overflow-y-auto overscroll-contain', className)}>{list}</div>
      )}
    </>
  );
}
