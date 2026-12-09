import {FilterCommand} from '@/components/shared/filter-menu';
import {CheckboxMark} from '@/components/ui/checkbox';
import {CommandEmpty, CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BankTransactionFilterParams,
} from '../types/bank-transaction';
import {PICKABLE_CATEGORIES, groupCategories} from '../utils/bank-transaction-category-meta';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

export function BankTransactionCategoryFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {selectedValues, toggle: handleSelect} = useBankTransactionArrayFilter(
    filters,
    'categories',
  );

  return (
    <FilterCommand search='Search categories…'>
      <CommandEmpty>No categories found.</CommandEmpty>
      {groupCategories(PICKABLE_CATEGORIES).map((group) => (
        <CommandGroup key={group.label ?? 'categories'} heading={group.label ?? undefined}>
          {group.categories.map((category) => (
            <CommandItem
              key={category}
              value={BANK_TRANSACTION_CATEGORY_LABELS[category]}
              onSelect={() => handleSelect(category)}
              checked={selectedValues.includes(category)}
            >
              <CheckboxMark checked={selectedValues.includes(category)} className='mr-1' />
              <BankTransactionCategoryIcon category={category} className='h-5 w-5' />
              <span className='truncate'>{BANK_TRANSACTION_CATEGORY_LABELS[category]}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      ))}
    </FilterCommand>
  );
}
