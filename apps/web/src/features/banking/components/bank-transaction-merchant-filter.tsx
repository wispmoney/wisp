import {MERCHANT_SEARCH_MAX_LENGTH} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {useState} from 'react';

import {FilterCommand, FilterPaneScroll} from '@/components/shared/filter-menu';
import {LoadErrorState} from '@/components/shared/state-message';
import {CommandEmpty, CommandGroup, CommandItem} from '@/components/ui/command';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useMerchantOptions} from '@/features/merchants/api/use-merchant-options';
import {useBankTransactionMerchantFilter} from '@/hooks/use-bank-transaction-merchant-filter';
import {useDebouncedValue} from '@/hooks/use-debounced-value';

import type {BankTransactionFilterParams} from '../types/bank-transaction';

export function BankTransactionMerchantFilter({filters}: {filters: BankTransactionFilterParams}) {
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query);
  const merchants = useMerchantOptions(search);
  const chosen = useGetMerchant(filters.merchantGroup);
  const {isOn, toggle} = useBankTransactionMerchantFilter(filters);

  if (merchants.isError && merchants.data === undefined) {
    return (
      <FilterPaneScroll>
        <LoadErrorState
          size='section'
          className='px-2'
          title="Couldn't load merchants"
          error={merchants.error}
          onRetry={() => void merchants.refetch()}
        />
      </FilterPaneScroll>
    );
  }

  // Without a search the server lists only the merchants most spent at, which can leave out the chosen one.
  const isChosenMissing =
    !search.trim() &&
    filters.merchantGroup !== undefined &&
    !merchants.data?.some(({id}) => isOn(id));
  const isPending = merchants.isPending || (isChosenMissing && chosen.isPending);
  const options = isPending
    ? []
    : [...(isChosenMissing && chosen.merchant ? [chosen.merchant] : []), ...(merchants.data ?? [])];

  const emptyText = () => {
    if (isPending) return 'Loading merchants…';
    return query.trim() ? 'No merchants found.' : 'No merchants yet.';
  };

  return (
    <FilterCommand
      search='Search merchants…'
      query={query}
      onQueryChange={(next) => setQuery(next.slice(0, MERCHANT_SEARCH_MAX_LENGTH))}
    >
      <CommandEmpty>{emptyText()}</CommandEmpty>
      <CommandGroup>
        {options.map((merchant) => (
          <CommandItem
            key={merchant.id}
            value={merchant.id}
            checked={isOn(merchant.id)}
            onSelect={() => toggle(merchant.id)}
          >
            <span className='flex-1 truncate'>{merchant.name}</span>
            {isOn(merchant.id) && <Check aria-hidden='true' className='text-primary' />}
          </CommandItem>
        ))}
      </CommandGroup>
    </FilterCommand>
  );
}
