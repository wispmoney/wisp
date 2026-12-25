import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {useMemo, useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {SearchList} from '@/components/core/search-list';
import {SelectField} from '@/components/core/select-field';
import {StepPage} from '@/components/core/step-page';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankMark} from '@/features/banking/components/bank-mark';
import {CountryFlag} from '@/features/banking/components/country-flag';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {browserRegion, countryName} from '@/utils/countries';
import {matchesSearch} from '@/utils/text-search';

type FindBankProps = {
  country: string | undefined;
  onCountry: (code: string) => void;
  search: string;
  onSearch: (search: string) => void;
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
  const failure = useHeldFailure(read, !supportedBanks);
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const [initialSearch] = useState(search);
  const countries = useMemo(() => countryOptions(supportedBanks ?? []), [supportedBanks]);
  const [likely, setLikely] = useState<string>();
  if (likely === undefined && countries.length > 0)
    setLikely(likelyCountry(countries, connections?.map(({aspspCountry}) => aspspCountry) ?? []));
  const country =
    countries.find(({value}) => value === chosen) ?? countries.find(({value}) => value === likely);
  const query = search.trim();
  const banks = useMemo(
    () =>
      (supportedBanks ?? [])
        .filter((bank) =>
          query ? matchesSearch(bank.name, query) : bank.country === country?.value,
        )
        .sort((left, right) => left.name.localeCompare(right.name)),
    [country?.value, query, supportedBanks],
  );
  const noMatch = [
    query ? `No bank called "${query}".` : 'No banks are available to connect right now.',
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
          <ChoiceBones label='Loading banks…' count={BONES} />
        </>
      );
    return (
      <SearchList
        leadsOn
        clearable
        label='Search all banks'
        defaultQuery={initialSearch}
        onQueryChange={onSearch}
        items={banks.map((bank) => ({
          value: bankKey(bank),
          label: bank.name,
          mark: (
            <BankMark round name={bank.name} artwork={{logo: bank.logo, logoUrl: bank.logoUrl}} />
          ),
          note: query ? countryName(bank.country) : undefined,
        }))}
        empty={noMatch}
        instead={
          <div>
            {country && (
              <SelectField
                look='text'
                label='Country'
                value={country.value}
                shown={query ? 'All countries' : undefined}
                onValueChange={onCountry}
                options={countries}
                search={{label: 'Search countries', noMatch: 'No country with this name'}}
              />
            )}
            <p
              role='status'
              className='font-text text-copy text-pretty wrap-anywhere text-ink-quiet'
            >
              {banks.length === 0 && <span className='block py-3'>{noMatch}</span>}
            </p>
          </div>
        }
        value={null}
        onValueChange={(key) => {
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
        onImportInstead && (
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

function countryOptions(banks: readonly BankConnectionAspsp[]) {
  const counts = new Map<string, number>();
  for (const bank of banks) counts.set(bank.country, (counts.get(bank.country) ?? 0) + 1);
  return [...counts]
    .map(([code, count]) => ({
      value: code,
      label: countryName(code),
      keywords: code,
      mark: <CountryFlag code={code} />,
      note: `${count} ${count === 1 ? 'bank' : 'banks'}`,
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

function likelyCountry(countries: readonly CountryOption[], connected: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const code of connected) counts.set(code, (counts.get(code) ?? 0) + 1);
  const fromConnections = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const fromBrowser = browserRegion((region) => countries.some(({value}) => value === region));
  const code = fromConnections ?? fromBrowser;
  return (countries.find(({value}) => value === code) ?? countries[0]).value;
}
