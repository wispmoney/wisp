import {
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BankTransactionCategorizationSource,
} from '@wisp/contracts';

import {FilterCommand} from '@/components/shared/filter-menu';
import {CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {BankTransactionFilterParams} from '../types/bank-transaction';
import {formatBankTransactionCategorySource} from '../utils/formatters';
import {FilterCheckIndicator} from './bank-transaction-multi-select-filter';

function getSourceLabel(source: BankTransactionCategorizationSource) {
  return formatBankTransactionCategorySource(source) ?? source;
}

export function BankTransactionCategorySourceFilter({
  filters,
}: {
  filters: BankTransactionFilterParams;
}) {
  const {selectedValues, toggle: handleSelect} = useBankTransactionArrayFilter(
    filters,
    'categorySources',
  );

  return (
    <FilterCommand>
      <CommandGroup>
        {BANK_TRANSACTION_CATEGORIZATION_SOURCES.map((source) => {
          const isSelected = selectedValues.includes(source);
          return (
            <CommandItem
              key={source}
              value={getSourceLabel(source)}
              onSelect={() => handleSelect(source)}
              checked={isSelected}
            >
              <FilterCheckIndicator isSelected={isSelected} />
              <span className='truncate'>{getSourceLabel(source)}</span>
            </CommandItem>
          );
        })}
      </CommandGroup>
    </FilterCommand>
  );
}
