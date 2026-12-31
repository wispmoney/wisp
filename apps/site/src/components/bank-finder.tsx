import {ChevronLeft, ChevronRight, Info} from 'lucide-react';
import {Suspense, lazy, useEffect, useMemo, useRef, useState} from 'react';

import {ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {FIELD_LARGE, FIELD_LOOK, SearchField} from '@/components/core/field';
import {IconButton} from '@/components/core/icon-button';
import {NoMatches} from '@/components/core/no-matches';
import {cn} from '@/utils/cn';

import {type FinderCountry, findBanks, toFind} from '../banks/find-banks';
import type {FinderBank} from '../banks/finder-banks';
import {AnswerHeads, BankRow} from './bank-row';
import {EverywhereMark} from './everywhere-mark';
import {useBankList} from './use-bank-list';

const ROWS = 5;
const LONGEST_NAME = 80;

const CountryPicker = lazy(() => import('./country-picker'));

const PickerRoom = () => (
  <div
    aria-hidden
    className={cn(
      FIELD_LOOK,
      FIELD_LARGE,
      'flex min-h-field items-center gap-2.5 text-field text-ink-quiet',
    )}
  >
    <EverywhereMark />
    All countries
  </div>
);

export type BankFinderProps = {
  examples: FinderBank[];
  countries: FinderCountry[];
  showsSync: boolean;
  syncComesSoon: boolean;
};

export function BankFinder({examples, countries, showsSync, syncComesSoon}: BankFinderProps) {
  const root = useRef<HTMLDivElement>(null);
  const {banks, failure} = useBankList();
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [isInBrowser, setIsInBrowser] = useState(false);
  useEffect(() => {
    const typedEarly = root.current!.querySelector('input')!.value;
    if (typedEarly) setQuery(typedEarly);
    setIsInBrowser(true);
  }, []);

  const ready = useMemo(() => banks && toFind(banks, countries), [banks, countries]);
  const searched = query.trim();
  const isSearching = searched !== '' || country !== null;
  const found = useMemo(
    () => (ready && isSearching ? findBanks(ready, {query, country}) : undefined),
    [ready, isSearching, query, country],
  );
  const shown = isSearching ? found : examples;
  const pages = Math.ceil((shown?.length ?? 0) / ROWS);
  const syncOf = ({listed = []}: FinderBank) => {
    if (!showsSync) return 'hidden';
    const isListed = country === null ? listed.length > 0 : listed.includes(country);
    return isListed ? 'listed' : 'not-listed';
  };
  const placeOf = (code: string | null) =>
    countries.find((one) => one.code === code)?.name ?? 'Any country';
  const search = (next: string) => {
    setQuery(next);
    setPage(0);
  };
  const count = () => {
    if (!isSearching) return 'Examples';
    if (!shown) return failure ? '' : 'Loading banks';
    if (shown.length === 0) return 'No bank found';
    return shown.length === 1 ? '1 bank' : `${shown.length} banks`;
  };

  return (
    <div ref={root} id='finder' className='reading-own font-text'>
      <div className='finder-card'>
        <div className='finder-controls'>
          <SearchField
            size='large'
            label='Bank or country'
            text={query}
            maxLength={LONGEST_NAME}
            autoComplete='off'
            onChange={({currentTarget}) => search(currentTarget.value)}
            onClear={() => search('')}
          />
          {isInBrowser ? (
            <Suspense fallback={<PickerRoom />}>
              <CountryPicker
                countries={countries}
                value={country}
                onValueChange={(next) => {
                  setCountry(next);
                  setPage(0);
                }}
              />
            </Suspense>
          ) : (
            <PickerRoom />
          )}
        </div>
        <div className='flex min-h-site-finder-line items-center justify-between gap-3 py-1 text-detail text-ink-quiet'>
          <span role='status' className={cn(shown?.length === 0 && 'sr-only')}>
            {count()}
          </span>
          {pages > 1 && (
            <span className='-mr-2 flex items-center tabular-nums'>
              <IconButton
                label='Previous banks'
                icon={<ChevronLeft />}
                locked={page === 0}
                onClick={() => setPage(page - 1)}
              />
              <span>{`${page + 1} of ${pages}`}</span>
              <IconButton
                label='Next banks'
                icon={<ChevronRight />}
                locked={page === pages - 1}
                onClick={() => setPage(page + 1)}
              />
            </span>
          )}
        </div>
        {!shown && !failure && <ChoiceBones detailed label='Loading banks' count={ROWS} />}
        {!shown && failure && <FailedLoad title="Couldn't load the banks" failure={failure} />}
        {shown && (
          <>
            {shown.length === 0 && (
              <NoMatches
                size='section'
                searched={{query: searched, what: 'bank'}}
                help='Check the spelling or the country. A bank that is missing here can still work.'
              />
            )}
            <AnswerHeads sync={showsSync ? 'listed' : 'hidden'} soon={syncComesSoon} />
            <ul>
              {shown.slice(page * ROWS, (page + 1) * ROWS).map((bank) => (
                <BankRow
                  key={`${bank.country} ${bank.name}`}
                  name={bank.name}
                  place={placeOf(bank.country)}
                  logo={bank.logo}
                  guide={bank.guide}
                  sync={syncOf(bank)}
                />
              ))}
              {shown.length === 0 && (
                <BankRow
                  name={null}
                  place='Not in this list'
                  guide={undefined}
                  sync={showsSync ? 'not-listed' : 'hidden'}
                />
              )}
            </ul>
          </>
        )}
      </div>
      <p className='finder-note text-copy text-ink-quiet'>
        <Info aria-hidden className='mt-0.75 size-4.5 shrink-0 icon-stroke' />
        <span>
          {showsSync &&
            `Bank sync is part of Plus${syncComesSoon ? ' and is coming soon' : ''}. The list is the provider's, and whether it works for you depends on your bank and account. `}
          CAMT.053, MT940 and OFX files work from any bank.
        </span>
      </p>
    </div>
  );
}
