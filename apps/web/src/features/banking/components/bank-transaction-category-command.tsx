import type {BankTransactionCategory} from '@wisp/contracts';
import {Check} from 'lucide-react';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';

import {
  BANK_TRANSACTION_CATEGORY_META,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

/**
 * The pickable categories in their groups under a search that stays put while only the list scrolls. The current
 * category, when there is one, carries a check.
 */
export function BankTransactionCategoryCommand({
  selected,
  onPick,
}: {
  selected?: BankTransactionCategory | '';
  onPick: (category: BankTransactionCategory) => void;
}) {
  return (
    <Command className='bg-transparent'>
      <CommandInput placeholder='Search categories...' />
      {/* The app's own scrollbar, as tall as the categories need up to its cap. */}
      <ScrollArea
        type='auto'
        className='grid [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:max-h-72'
        data-testid='category-command-scroll'
      >
        <CommandList className='max-h-none overflow-visible'>
          <CommandEmpty>No categories found.</CommandEmpty>
          {groupCategories(PICKABLE_CATEGORIES).map((group) => (
            <CommandGroup key={group.label ?? 'categories'} heading={group.label ?? undefined}>
              {group.categories.map((category) => (
                <CommandItem
                  key={category}
                  value={BANK_TRANSACTION_CATEGORY_META[category].label}
                  onSelect={() => onPick(category)}
                >
                  <BankTransactionCategoryOption category={category} />
                  {selected !== undefined && (
                    <Check
                      aria-hidden='true'
                      className={cn('ml-auto', category === selected ? 'opacity-100' : 'opacity-0')}
                    />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </ScrollArea>
    </Command>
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
