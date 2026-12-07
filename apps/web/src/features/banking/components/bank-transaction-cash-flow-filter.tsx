import {BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES} from '@wisp/contracts';
import * as React from 'react';

import {FilterCommand} from '@/components/shared/filter-menu';
import {CheckboxMark} from '@/components/ui/checkbox';
import {CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionCashFlowFilter} from '@/hooks/use-bank-transaction-cash-flow-filter';
import {cn} from '@/utils/cn';

import {type BankTransactionFilterParams, isInternalMovementKind} from '../types/bank-transaction';
import {CASH_FLOW_LABELS} from '../utils/drill-filters';

const selectionLabel = (selection: boolean | 'mixed') => {
  if (selection === 'mixed') return 'Partially selected';
  if (selection) return 'Selected';
  return 'Not selected';
};

export function BankTransactionCashFlowFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {getSelection, toggle: handleSelect} = useBankTransactionCashFlowFilter(filters);
  const selectionDescriptionId = React.useId();

  return (
    <FilterCommand>
      <CommandGroup>
        {BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.map((eventType) => {
          const selection = getSelection(eventType);
          const isSelected = selection === true;
          return (
            <CommandItem
              key={eventType}
              value={CASH_FLOW_LABELS[eventType]}
              aria-describedby={`${selectionDescriptionId}-${eventType}`}
              data-filter-selected={selection}
              onSelect={() => void handleSelect(eventType)}
              checked={isSelected}
              // Currency exchanges and own transfers narrow Internal movements, so they sit under it.
              className={cn(isInternalMovementKind(eventType) && 'pl-8')}
            >
              <CheckboxMark
                checked={selection === 'mixed' ? 'indeterminate' : isSelected}
                className='mr-2'
              />
              <span className='truncate'>{CASH_FLOW_LABELS[eventType]}</span>
            </CommandItem>
          );
        })}
      </CommandGroup>
      {BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.map((eventType) => (
        <span key={eventType} id={`${selectionDescriptionId}-${eventType}`} className='sr-only'>
          {selectionLabel(getSelection(eventType))}
        </span>
      ))}
    </FilterCommand>
  );
}
