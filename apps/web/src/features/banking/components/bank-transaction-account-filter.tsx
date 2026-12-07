import {FilterCommand, FilterPaneScroll} from '@/components/shared/filter-menu';
import {LoadErrorState} from '@/components/shared/state-message';
import {CommandEmpty, CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {BankTransactionFilterParams} from '../types/bank-transaction';
import {BankAccountLabel} from './bank-account-label';
import {FilterCheckIndicator} from './bank-transaction-multi-select-filter';

/** A list this short is read at a glance; past it a search box heads the options. */
const ACCOUNTS_WITHOUT_SEARCH = 8;

/**
 * The account options for the filter menu. With one known account there is nothing to choose, so the filter menu leaves
 * the filter out (`showsAccountFilter`); while accounts load or fail, it says so instead.
 */
export function BankTransactionAccountFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {accounts, isPending, isError, error, refetch} = useActiveBankAccounts();
  const {selectedValues, toggle: handleSelect} = useBankTransactionArrayFilter(
    filters,
    'bankAccountIds',
  );

  if (isError) {
    return (
      <FilterPaneScroll>
        <LoadErrorState
          size='section'
          className='px-2'
          title="Couldn't load bank accounts"
          error={error}
          onRetry={refetch}
        />
      </FilterPaneScroll>
    );
  }
  if (isPending || accounts.length === 0) {
    return (
      <FilterPaneScroll>
        <p className='text-body-small text-muted-foreground'>
          {isPending ? 'Loading bank accounts…' : 'Bank accounts are unavailable.'}
        </p>
      </FilterPaneScroll>
    );
  }

  return (
    <FilterCommand
      search={accounts.length > ACCOUNTS_WITHOUT_SEARCH ? 'Search bank accounts…' : undefined}
    >
      <CommandEmpty>No bank accounts found.</CommandEmpty>
      <CommandGroup>
        {accounts.map((account) => (
          <CommandItem
            key={account.id}
            // Two accounts can share their name, bank and currency: the id keeps each its own row.
            value={account.id}
            keywords={[account.name, account.bankName, account.currency]}
            onSelect={() => handleSelect(account.id)}
            checked={selectedValues.includes(account.id)}
          >
            <FilterCheckIndicator isSelected={selectedValues.includes(account.id)} />
            <BankAccountLabel
              accountName={account.name}
              bankName={account.bankName}
              currency={account.currency}
            />
          </CommandItem>
        ))}
      </CommandGroup>
    </FilterCommand>
  );
}
