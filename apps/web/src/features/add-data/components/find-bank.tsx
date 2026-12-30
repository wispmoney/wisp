import {useQuery} from '@tanstack/react-query';
import {type BankConnectionAspsp, bankSearchNames} from '@wisp/contracts';
import {useMemo, useState} from 'react';

import {Button} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {NoMatches} from '@/components/core/no-matches';
import {BELOW_STEP_TOP} from '@/components/core/pinned-search';
import {StepPage} from '@/components/core/step-page';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankFinder} from '@/features/banking/components/bank-finder';
import {BankMark} from '@/features/banking/components/bank-mark';
import {type BankSearch, searchesEverywhere} from '@/features/banking/utils/bank-search';
import {countryOptions} from '@/features/banking/utils/country-options';
import {PICKER_COUNTRIES} from '@/features/file-import/utils/picked-bank';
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
  awaitsImportAnswer: boolean;
};

const COVERED = countryOptions(PICKER_COUNTRIES.map((code) => [code]));
const bankKey = ({country, name}: BankConnectionAspsp) => `${country}:${name}`;

export function FindBank({
  country: chosen,
  onCountry,
  search,
  onSearch,
  onPick,
  onImportInstead,
  awaitsImportAnswer,
}: FindBankProps) {
  const {supportedBanks, ...read} = useGetSupportedBanks(true);
  const failure = useHeldFailure({...read, data: supportedBanks});
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const countries = useMemo(
    () => (supportedBanks ? countryOptions(bankCounts(supportedBanks, chosen)) : COVERED),
    [chosen, supportedBanks],
  );
  const guess = likelyCountry(countries, connections?.map(({aspspCountry}) => aspspCountry) ?? []);
  const [likely, setLikely] = useState<string>();
  if (likely === undefined && guess !== undefined && (supportedBanks || connections))
    setLikely(guess);
  const countryOf = (code: string | undefined) => countries.find(({value}) => value === code);
  const country = countryOf(chosen) ?? countryOf(likely) ?? countryOf(guess);
  const query = search.query.trim();
  const everywhere = searchesEverywhere(search);
  const banks = useMemo(
    () =>
      (supportedBanks ?? [])
        .filter(
          (bank) =>
            (everywhere || bank.country === country?.value) &&
            (query === '' || matchesSearch(bankSearchNames(bank.name).join(' '), query)),
        )
        .sort((left, right) => left.name.localeCompare(right.name)),
    [country?.value, everywhere, query, supportedBanks],
  );
  const place = everywhere || !country || !supportedBanks?.length ? '' : ` in ${country.label}`;
  const instead = onImportInstead && 'You can add a statement instead.';
  const noMatch = (clear: () => void) =>
    query ? (
      <NoMatches
        size='section'
        searched={{query, what: 'bank', place}}
        help={instead}
        onClear={clear}
      />
    ) : (
      <EmptyText title={`No banks${place} can be connected yet`} detail={instead} />
    );
  return (
    <StepPage
      kicker='Bank sync'
      title='Find your bank'
      foot={
        (onImportInstead || awaitsImportAnswer) && (
          <Button
            variant='text'
            onClick={onImportInstead}
            className={onImportInstead ? undefined : 'invisible'}
          >
            Add a statement instead
          </Button>
        )
      }
    >
      <div className={BELOW_STEP_TOP}>
        <BankFinder
          isLoading={!supportedBanks}
          failed={failure && <FailedLoad title="Couldn't load banks" failure={failure} />}
          banks={banks.map((bank) => ({
            value: bankKey(bank),
            label: bank.name,
            mark: <BankMark name={bank.name} artwork={{logo: bank.logo, logoUrl: bank.logoUrl}} />,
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
      </div>
    </StepPage>
  );
}

type CountryOption = ReturnType<typeof countryOptions>[number];

function bankCounts(banks: readonly BankConnectionAspsp[], chosen: string | undefined) {
  const counts = new Map(chosen ? [[chosen, 0]] : []);
  for (const bank of banks) counts.set(bank.country, (counts.get(bank.country) ?? 0) + 1);
  return counts;
}

function likelyCountry(countries: readonly CountryOption[], connected: readonly string[]) {
  const counts = new Map<string, number>();
  const isListed = (code: string) => countries.some(({value}) => value === code);
  for (const code of connected.filter(isListed)) counts.set(code, (counts.get(code) ?? 0) + 1);
  const fromConnections = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const fromBrowser = browserRegion(isListed);
  const code = fromConnections ?? fromBrowser;
  return (countries.find(({value}) => value === code) ?? countries[0])?.value;
}
