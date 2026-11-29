import {
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BankTransactionCategorizationSource,
} from '@wisp/contracts';

import {CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {BankTransactionFilterParams} from '../types/bank-transaction';
import {formatBankTransactionCategorySource} from '../utils/formatters';
import {FilterCommand} from './bank-transaction-filter-pane';
import {FilterCheckIndicator} from './bank-transaction-multi-select-filter';

function getSourceLabel(source: BankTransactionCategorizationSource) {
  return formatBankTransactionCategorySource(source) ?? source;
}

/** The category source options for "+ Add filter". */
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
