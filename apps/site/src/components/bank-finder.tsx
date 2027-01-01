import {ChevronLeft, ChevronRight, Info} from 'lucide-react';
import {Suspense, lazy, useEffect, useMemo, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {SearchField} from '@/components/core/field';
import {IconButton} from '@/components/core/icon-button';
import {SelectBarWaiting} from '@/components/core/select-bar';
import {cn} from '@/utils/cn';

import {
  type FinderCountry,
  closeNames,
  countryWithoutBanks,
  findBanks,
  isListedIn,
  toFind,
} from '../banks/find-banks';
import type {FinderBank} from '../banks/finder-banks';
import {BankRow, type SyncAnswer, WaitingRow} from './bank-row';
import {EverywhereMark} from './everywhere-mark';
import {NoBank, NoCountry, countryTitle, didYouMean} from './no-bank';
import {useBankList} from './use-bank-list';

const ROWS = 5;
const LONGEST_NAME = 80;

const CountryPicker = lazy(() => import('./country-picker'));

const PICKER_ROOM = <SelectBarWaiting mark={<EverywhereMark />} words='All countries' />;

export type BankFinderProps = {
  examples: FinderBank[];
  countries: FinderCountry[];
  showsSync: boolean;
  syncComesSoon: boolean;
};

type PageButtonsProps = {page: number; pages: number; onPage: (page: number) => void};

const PageButtonsRoom = () => (
  <span className='finder-pages'>
    <span className='size-control' />
  </span>
);

const PageButtons = ({page, pages, onPage}: PageButtonsProps) => (
  <span className='finder-pages tabular-nums'>
    <IconButton
      label='Previous banks'
      icon={<ChevronLeft />}
      locked={page === 0}
      onClick={() => onPage(page - 1)}
    />
    <span className='text-right' style={{minWidth: `${`${pages} of ${pages}`.length}ch`}}>
      {`${page + 1} of ${pages}`}
    </span>
    <IconButton
      label='Next banks'
      icon={<ChevronRight />}
      locked={page >= pages - 1}
      onClick={() => onPage(page + 1)}
    />
  </span>
);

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

  const offered = useMemo(() => countries.filter((one) => one.isOffered), [countries]);
  const ready = useMemo(() => banks && toFind(banks, countries), [banks, countries]);
  const searched = query.trim();
  const isSearching = searched !== '' || country !== null;
  const found = useMemo(
    () => (ready && isSearching ? findBanks(ready, {query, country}) : undefined),
    [ready, isSearching, query, country],
  );
  const shown = isSearching
    ? found
    : examples.map((bank) => ({bank, isListed: isListedIn(bank, [])}));
  const pages = Math.ceil((shown?.length ?? 0) / ROWS);
  const missing = useMemo(() => {
    if (!ready || found?.length !== 0) return undefined;
    const asked = {query, country};
    const named = countryWithoutBanks(ready, asked);
    if (named) return {country: named, close: [], isElsewhere: false};
    const isElsewhere = country !== null && findBanks(ready, {query, country: null}).length > 0;
    return {country: undefined, close: closeNames(ready, asked), isElsewhere};
  }, [ready, found, query, country]);
  const syncAnswer = (isListed: boolean): SyncAnswer => {
    if (!isListed) return 'not-available';
    return syncComesSoon ? 'planned' : 'available';
  };
  const placeOf = (code: string | null) =>
    countries.find((one) => one.code === code)?.name ?? 'Any country';
  const search = (next: string) => {
    setQuery(next);
    setPage(0);
  };
  const searchFor = (name: string) => {
    search(name);
    root.current!.querySelector('input')!.focus();
  };
  const searchEverywhere = () => {
    setCountry(null);
    searchFor(query);
  };
  const count = () => {
    if (!isSearching) return 'Examples';
    if (!shown) return failure ? '' : 'Loading banks';
    if (missing?.country) return countryTitle({country: missing.country.name, showsSync});
    if (missing) return ['No bank found', didYouMean(missing.close)].filter(Boolean).join('. ');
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
            <Suspense fallback={PICKER_ROOM}>
              <CountryPicker
                countries={offered}
                value={country}
                onValueChange={(next) => {
                  setCountry(next);
                  setPage(0);
                }}
              />
            </Suspense>
          ) : (
            PICKER_ROOM
          )}
        </div>
        <div className={cn('text-detail text-ink-quiet', missing ? 'pt-3' : 'finder-line')}>
          <span role='status' className={missing ? 'sr-only' : 'finder-count'}>
            {count()}
          </span>
          {pages > 1 && <PageButtons page={page} pages={pages} onPage={setPage} />}
          {pages <= 1 && !missing && <PageButtonsRoom />}
        </div>
        {!shown && !failure && (
          <ul aria-hidden>
            {Array.from({length: ROWS}, (_, index) => (
              <WaitingRow key={index} showsSync={showsSync} />
            ))}
          </ul>
        )}
        {!shown && failure && <FailedLoad title="Couldn't load the banks" failure={failure} />}
        {missing &&
          (missing.country ? (
            <NoCountry country={missing.country.name} showsSync={showsSync} />
          ) : (
            <NoBank
              query={searched}
              country={country === null ? undefined : placeOf(country)}
              close={missing.close}
              onSearch={searchFor}
              onSearchEverywhere={missing.isElsewhere ? searchEverywhere : undefined}
            />
          ))}
        {shown && shown.length > 0 && (
          <ul>
            {shown.slice(page * ROWS, (page + 1) * ROWS).map(({bank, isListed}) => (
              <BankRow
                key={`${bank.country} ${bank.name}`}
                name={bank.name}
                place={placeOf(bank.country)}
                logo={bank.logo}
                guide={bank.guide}
                sync={showsSync ? syncAnswer(isListed) : undefined}
              />
            ))}
          </ul>
        )}
      </div>
      <p className='finder-note text-copy text-ink-quiet'>
        <Info aria-hidden className='mt-0.75 size-4.5 shrink-0 icon-stroke' />
        <span>
          Statement files are free and work from any bank, as CSV, Excel, CAMT.053, MT940 or OFX.
          {showsSync &&
            ` Bank sync is part of Plus${syncComesSoon ? ' and is coming soon' : ''}. The list of banks for it comes from Wisp's bank sync provider. Whether it works for you depends on your bank and your account.`}
        </span>
      </p>
    </div>
  );
}
