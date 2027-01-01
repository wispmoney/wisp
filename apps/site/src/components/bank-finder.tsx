import {useEffect, useMemo, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SearchField} from '@/components/core/field';

import {
  type FinderCountry,
  closeNames,
  countryWithoutBanks,
  findBanks,
  isListedIn,
  toFind,
} from '../banks/find-banks';
import type {FinderBank} from '../banks/finder-banks';
import {BankLink, WaitingBank} from './bank-link';
import {NoBank, NoCountry, countryTitle, didYouMean} from './no-bank';
import {useBankList} from './use-bank-list';

const AT_ONCE = 10;
const WAITING_ROWS = 5;
const LONGEST_NAME = 80;

export type TestedBank = {shortName: string; bank: FinderBank};
export type BankFinderProps = {
  tested: {place: string; banks: TestedBank[]}[];
  countries: FinderCountry[];
  showsSync: boolean;
};

export function BankFinder({tested, countries, showsSync}: BankFinderProps) {
  const root = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const {banks, failure} = useBankList();
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState(AT_ONCE);
  useEffect(() => {
    const typedEarly = root.current!.querySelector('input')!.value;
    if (typedEarly) setQuery(typedEarly);
  }, []);

  const ready = useMemo(() => banks && toFind(banks, countries), [banks, countries]);
  const searched = query.trim();
  const found = useMemo(
    () => (ready && searched ? findBanks(ready, query) : undefined),
    [ready, searched, query],
  );
  const missing = useMemo(() => {
    if (!ready || found?.length !== 0) return undefined;
    const country = countryWithoutBanks(ready, query);
    return {country, close: country ? [] : closeNames(ready, query)};
  }, [ready, found, query]);

  const placeOf = (code: string | null) =>
    countries.find((one) => one.code === code)?.name ?? 'Any country';
  const search = (next: string) => {
    setQuery(next);
    setRoom(AT_ONCE);
  };
  const searchFor = (name: string) => {
    search(name);
    root.current!.querySelector('input')!.focus();
  };
  const showMore = () => {
    flushSync(() => setRoom(room + AT_ONCE));
    results.current!.children[room]!.querySelector('a')!.focus();
  };
  const count = () => {
    if (!searched) return '';
    if (!found) return failure ? '' : 'Loading banks';
    if (missing?.country) return countryTitle({country: missing.country.name, showsSync});
    if (missing) return ['No bank found', didYouMean(missing.close)].filter(Boolean).join('. ');
    return found.length === 1 ? '1 bank' : `${found.length} banks`;
  };

  return (
    <div ref={root} id='finder' className='reading-own mt-8 font-text'>
      <div className='site-search'>
        <SearchField
          size='large'
          label='Bank or country'
          text={query}
          maxLength={LONGEST_NAME}
          autoComplete='off'
          onChange={({currentTarget}) => search(currentTarget.value)}
          onClear={() => search('')}
        />
      </div>
      <p role='status' className='sr-only'>
        {count()}
      </p>
      {!searched &&
        tested.map(({place, banks: own}) => (
          <section key={place} className='pt-8'>
            <h2 className='pb-1 text-copy font-semibold text-ink'>{place}</h2>
            <ul className='site-two-columns'>
              {own.map(({bank, shortName}) => (
                <BankLink
                  key={bank.guide}
                  bank={bank}
                  name={shortName}
                  hasSync={isListedIn(bank, [])}
                  showsSync={showsSync}
                />
              ))}
            </ul>
          </section>
        ))}
      {searched && !found && !failure && (
        <ul aria-hidden className='mt-4'>
          {Array.from({length: WAITING_ROWS}, (_, index) => (
            <WaitingBank key={index} showsSync={showsSync} />
          ))}
        </ul>
      )}
      {searched && !found && failure && (
        <div className='pt-6'>
          <FailedLoad title="Couldn't load the banks" failure={failure} />
        </div>
      )}
      {missing && (
        <div data-no-bank className='pt-6'>
          {missing.country ? (
            <NoCountry country={missing.country.name} showsSync={showsSync} />
          ) : (
            <NoBank query={searched} close={missing.close} onSearch={searchFor} />
          )}
        </div>
      )}
      {found && found.length > 0 && (
        <ul ref={results} className='mt-4'>
          {found.slice(0, room).map(({bank, isListed}) => (
            <BankLink
              key={`${bank.country} ${bank.name}`}
              bank={bank}
              place={placeOf(bank.country)}
              hasSync={isListed}
              showsSync={showsSync}
            />
          ))}
        </ul>
      )}
      {found && found.length > room && (
        <div className='pt-3'>
          <Button variant='text' onClick={showMore}>
            Show more banks
          </Button>
        </div>
      )}
    </div>
  );
}
