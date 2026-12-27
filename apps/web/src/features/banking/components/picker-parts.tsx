/* eslint-disable react-refresh/only-export-components -- the pickers share these row classes and helpers with the parts */
import {Search} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {CHOICE_LIST} from '@/components/ui/choice-list';
import {Input} from '@/components/ui/input';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';
import {matchesSearch} from '@/utils/text-search';

import {CountryFlag} from './country-flag';

export type CountryOption = {code: string; label: string; bankCount: number};

export const ROW_SHAPE =
  'grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2 text-left';
export const ROW = cn(
  ROW_SHAPE,
  'hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:wash-selection aria-[current=true]:hover:wash-selection-hover',
);
export const COUNTRY_SHAPE =
  'mb-3 flex min-h-11 w-full items-center gap-3 rounded-md border px-3 text-left text-body';

export function CountryStep({
  countries,
  selected,
  onSelect,
}: {
  countries: CountryOption[];
  selected: string;
  onSelect: (code: string) => void;
}) {
  const [query, setQuery] = useState('');
  const shown = countries.filter((country) =>
    matchesSearch(`${country.label} ${country.code}`, query),
  );
  return (
    <>
      <SearchField
        value={query}
        onChange={setQuery}
        label='Search countries'
        placeholder={`Search ${countOf(countries.length, 'country', 'countries')}`}
      />
      <List empty={shown.length === 0 ? `No country called "${query}"` : null}>
        {shown.map((country) => (
          <li key={country.code}>
            <button
              type='button'
              className={ROW}
              aria-current={country.code === selected || undefined}
              onClick={() => onSelect(country.code)}
            >
              <CountryFlag code={country.code} />
              <span className='min-w-0 truncate text-body'>{country.label}</span>
              <span className='numeric text-body-small text-muted-foreground'>
                {countOf(country.bankCount, 'bank', 'banks')}
              </span>
            </button>
          </li>
        ))}
      </List>
    </>
  );
}

export const countOf = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

export function SearchField({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <label className='relative mb-2 block'>
      <span className='sr-only'>{label}</span>
      <Search
        aria-hidden='true'
        className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground'
      />
      <Input
        type='search'
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete='off'
        enterKeyHint='search'
        className='h-11 pl-9'
      />
    </label>
  );
}

export function List({children, empty}: {children: ReactNode; empty: string | null}) {
  return (
    <ScrollArea type='auto' className='-mx-2 min-h-0 flex-1'>
      {empty ? (
        <p className='px-4 py-8 text-center text-body-small text-balance text-muted-foreground'>
          {empty}
        </p>
      ) : (
        <ul className={cn(CHOICE_LIST, 'pr-5 pl-2')}>{children}</ul>
      )}
    </ScrollArea>
  );
}

export function CountryButton({
  code,
  label,
  onClick,
  testId,
}: {
  code: string;
  label: string;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type='button'
      onClick={onClick}
      data-testid={testId}
      className={cn(
        COUNTRY_SHAPE,
        'hover:wash-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      )}
    >
      <CountryFlag code={code} />
      <span className='min-w-0 flex-1 truncate'>{label}</span>
      <span className='text-primary'>Change</span>
    </button>
  );
}
