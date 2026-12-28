import {type ReactNode, useRef} from 'react';

import {ChoiceBones} from '@/components/core/choice';
import {type SearchItem, SearchList} from '@/components/core/search-list';
import {SelectField} from '@/components/core/select-field';

import {type BankSearch, searchesEverywhere} from '../utils/bank-search';

const BONES = 9;

type BankFinderProps = {
  isLoading?: boolean;
  failed?: ReactNode;
  banks: SearchItem[];
  countries: SearchItem[];
  country: string | undefined;
  onCountry: (code: string) => void;
  search: BankSearch;
  onSearch: (search: BankSearch) => void;
  noMatch: string | null;
  onPick: (value: string) => void;
};

export function BankFinder({
  isLoading = false,
  failed,
  banks,
  countries,
  country,
  onCountry,
  search,
  onSearch,
  noMatch,
  onPick,
}: BankFinderProps) {
  const placeRef = useRef(search.listTop ?? 0);
  const everywhere = searchesEverywhere(search);
  const words = () =>
    isLoading ? (
      <ChoiceBones leadsOn label='Loading banks…' count={BONES} />
    ) : (
      <p role='status' className='font-text text-copy text-balance wrap-anywhere text-ink-quiet'>
        {noMatch && <span className='block py-3'>{noMatch}</span>}
      </p>
    );
  return (
    <SearchList
      leadsOn
      clearable
      label='Search all banks'
      defaultQuery={search.query}
      onQueryChange={(query) =>
        onSearch({query, inCountry: search.inCountry && query.trim() !== ''})
      }
      items={banks}
      empty=''
      instead={
        <div>
          {country && (
            <SelectField
              look='text'
              label='Country'
              value={everywhere ? null : country}
              shown={everywhere ? 'All countries' : undefined}
              onValueChange={(code) => {
                onCountry(code);
                if (search.query.trim()) onSearch({...search, inCountry: true});
              }}
              options={countries}
              search={{
                label: 'Search countries',
                noMatch: (name) => `No country called "${name}"`,
              }}
            />
          )}
        </div>
      }
      ownScroll={{
        startsOverWith: country,
        placeRef,
        note: failed ? <div className='py-3'>{failed}</div> : words(),
      }}
      value={null}
      onValueChange={(value) => {
        onSearch({...search, listTop: placeRef.current});
        onPick(value);
      }}
    />
  );
}
