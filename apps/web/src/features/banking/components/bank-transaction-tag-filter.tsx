import {FilterCommand, FilterPaneScroll} from '@/components/shared/filter-menu';
import {LoadErrorState} from '@/components/shared/state-message';
import {CommandEmpty, CommandGroup, CommandItem} from '@/components/ui/command';
import {useBankTransactionArrayFilter} from '@/hooks/use-bank-transaction-array-filter';

import {useGetTags} from '../api/use-notes-and-tags';
import {BankTransactionFilterParams} from '../types/bank-transaction';
import {FilterCheckIndicator} from './bank-transaction-multi-select-filter';
import {TagLabel} from './tag-pill';

/** The tag options for the filter menu: a row matches when it carries any picked tag. */
export function BankTransactionTagFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {tags, isPending, isError, error, refetch} = useGetTags();
  const {selectedValues, toggle} = useBankTransactionArrayFilter(filters, 'tagIds');

  if (isError) {
    return (
      <FilterPaneScroll>
        <LoadErrorState
          size='section'
          className='px-2'
          title="Couldn't load tags"
          error={error}
          onRetry={refetch}
        />
      </FilterPaneScroll>
    );
  }
  if (isPending || !tags?.length) {
    return (
      <FilterPaneScroll>
        <p className='px-2 text-body-small text-muted-foreground'>
          {isPending
            ? 'Loading tags…'
            : 'No tags yet. Add one to a transaction in its details or with Select.'}
        </p>
      </FilterPaneScroll>
    );
  }

  return (
    <FilterCommand search='Search tags…'>
      <CommandEmpty>No tags found.</CommandEmpty>
      <CommandGroup>
        {tags.map((tag) => (
          <CommandItem
            key={tag.id}
            value={tag.id}
            keywords={[tag.name]}
            onSelect={() => toggle(tag.id)}
          >
            <FilterCheckIndicator isSelected={selectedValues.includes(tag.id)} />
            <TagLabel tag={tag} />
            <span className='numeric text-body-small text-muted-foreground'>
              {tag.transactionCount.toLocaleString()}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    </FilterCommand>
  );
}
