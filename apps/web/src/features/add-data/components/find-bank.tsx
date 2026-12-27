import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {useMemo, useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {ListRoom} from '@/components/core/list-room';
import {StepPage} from '@/components/core/step-page';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankFinder} from '@/features/banking/components/bank-finder';
import {BankMark} from '@/features/banking/components/bank-mark';
import {type BankSearch, searchesEverywhere} from '@/features/banking/utils/bank-search';
import {countryOptions} from '@/features/banking/utils/country-options';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {browserRegion, countryName} from '@/utils/countries';
import {matchesSearch} from '@/utils/text-search';

type FindBankProps = {
  country: string | undefined;
  onCountry: (code: string) => void;
  search: BankSearch;
  onSearch: (search: BankSearch) => void;
  onPick: (bank: BankConnectionAspsp) => void;
  onImportInstead?: () => void;
};

const BONES = 9;
const bankKey = ({country, name}: BankConnectionAspsp) => `${country}:${name}`;

export function FindBank({
  country: chosen,
  onCountry,
  search,
  onSearch,
  onPick,
  onImportInstead,
}: FindBankProps) {
  const {supportedBanks, ...read} = useGetSupportedBanks(true);
  const failure = useHeldFailure({...read, data: supportedBanks});
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const countries = useMemo(
    () => countryOptions(bankCounts(supportedBanks ?? [])),
    [supportedBanks],
  );
  const [likely, setLikely] = useState<string>();
  if (likely === undefined && countries.length > 0)
    setLikely(likelyCountry(countries, connections?.map(({aspspCountry}) => aspspCountry) ?? []));
  const country =
    countries.find(({value}) => value === chosen) ?? countries.find(({value}) => value === likely);
  const query = search.query.trim();
  const everywhere = searchesEverywhere(search);
  const banks = useMemo(
    () =>
      (supportedBanks ?? [])
        .filter(
          (bank) =>
            (everywhere || bank.country === country?.value) &&
            (query === '' || matchesSearch(bank.name, query)),
        )
        .sort((left, right) => left.name.localeCompare(right.name)),
    [country?.value, everywhere, query, supportedBanks],
  );
  const noMatch = [
    query && `No bank called "${query}"${everywhere || !country ? '' : ` in ${country.label}`}.`,
    !query && 'No banks are available to connect right now.',
    onImportInstead && 'You can import a statement instead.',
  ]
    .filter(Boolean)
    .join(' ');
  const list = () => {
    if (failure) return <FailedLoad title="Couldn't load banks" failure={failure} />;
    if (!supportedBanks)
      return (
        <>
          <span className='mb-1.5 block h-field rounded-field bg-surface motion-safe:animate-breathe' />
          <span className='block min-h-property' />
          <ListRoom label='Banks'>
            <ChoiceBones leadsOn label='Loading banks…' count={BONES} />
          </ListRoom>
        </>
      );
    return (
      <BankFinder
        banks={banks.map((bank) => ({
          value: bankKey(bank),
          label: bank.name,
          mark: (
            <BankMark round name={bank.name} artwork={{logo: bank.logo, logoUrl: bank.logoUrl}} />
          ),
          note: everywhere ? countryName(bank.country) : undefined,
        }))}
        countries={countries}
        country={country?.value}
        onCountry={onCountry}
        search={search}
        onSearch={onSearch}
        noMatch={banks.length === 0 ? noMatch : null}
        onPick={(key) => {
          const bank = banks.find((option) => bankKey(option) === key);
          if (bank) onPick(bank);
        }}
      />
    );
  };
  return (
    <StepPage
      kicker='Bank sync'
      title='Find your bank'
      foot={
        onImportInstead &&
        (supportedBanks || failure) && (
          <Button variant='text' onClick={onImportInstead}>
            Import a statement instead
          </Button>
        )
      }
    >
      <div className='[--above-search:var(--spacing-step-top)] short:[--above-search:0px]'>
        {list()}
      </div>
    </StepPage>
  );
}

type CountryOption = ReturnType<typeof countryOptions>[number];

function bankCounts(banks: readonly BankConnectionAspsp[]) {
  const counts = new Map<string, number>();
  for (const bank of banks) counts.set(bank.country, (counts.get(bank.country) ?? 0) + 1);
  return counts;
}

function likelyCountry(countries: readonly CountryOption[], connected: readonly string[]): string {
  const counts = new Map<string, number>();
  const isListed = (code: string) => countries.some(({value}) => value === code);
  for (const code of connected.filter(isListed)) counts.set(code, (counts.get(code) ?? 0) + 1);
  const fromConnections = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const fromBrowser = browserRegion(isListed);
  const code = fromConnections ?? fromBrowser;
  return (countries.find(({value}) => value === code) ?? countries[0]).value;
}
