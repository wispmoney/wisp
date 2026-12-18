import {FilterCommand, FilterPaneScroll} from '@/components/shared/filter-menu';
import {LoadErrorState} from '@/components/shared/state-message';
import {CheckboxMark} from '@/components/ui/checkbox';
import {CommandEmpty, CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {BankTransactionFilterParams} from '../types/bank-transaction';
import {BankAccountLabel} from './bank-account-label';

const ACCOUNTS_WITHOUT_SEARCH = 8;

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
            value={account.id}
            keywords={[account.name, account.bankName, account.currency]}
            onSelect={() => handleSelect(account.id)}
            checked={selectedValues.includes(account.id)}
          >
            <CheckboxMark checked={selectedValues.includes(account.id)} className='mr-2' />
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
