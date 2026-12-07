import {Check} from 'lucide-react';

import {FilterCommand} from '@/components/shared/filter-menu';
import {CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionStatusFilter} from '@/hooks/use-bank-transaction-status-filter';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {STATUS_FILTER_OPTIONS} from '../utils/transaction-filter-list';

export function BankTransactionStatusFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {isOn, toggle} = useBankTransactionStatusFilter(filters);
  return (
    <FilterCommand>
      <CommandGroup>
        {STATUS_FILTER_OPTIONS.map(({key, label}) => (
          <CommandItem key={key} value={label} checked={isOn(key)} onSelect={() => toggle(key)}>
            <span className='flex-1 truncate'>{label}</span>
            {isOn(key) && <Check aria-hidden='true' className='text-primary' />}
          </CommandItem>
        ))}
      </CommandGroup>
    </FilterCommand>
  );
}
