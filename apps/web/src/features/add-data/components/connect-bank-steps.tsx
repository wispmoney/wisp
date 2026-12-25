import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {Landmark} from 'lucide-react';
import {type ReactNode, useMemo} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import type {FailureInPlace} from '@/components/core/gives-way';
import {LayerStep} from '@/components/core/layer-step';
import {StateBlock} from '@/components/core/state-block';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {browserRegion, countryName} from '@/utils/countries';

import {BankList, BankListBones, CountryList, type CountryOption} from './connect-bank-lists';
import {ConfirmStep} from './connect-confirm';
import {ReturnedStep} from './connect-returned';
import type {ConnectStep, ConnectingBank} from './connect-steps';

type ConnectBankStepsProps = {
  step: ConnectStep;
  onStep: (step: ConnectStep) => void;
  countryCode: string | undefined;
  onCountryCode: (code: string) => void;
  search: string;
  onSearch: (search: string) => void;
  onBack?: () => void;
  onConnect: (bank: ConnectingBank) => void;
  isStarting: boolean;
  startFailure: FailureInPlace;
  onImportInstead?: () => void;
};

export function ConnectBankSteps({
  step,
  onStep,
  onBack,
  onConnect,
  isStarting,
  startFailure,
  onImportInstead,
  ...choosing
}: ConnectBankStepsProps) {
  const toBanks = () => onStep({kind: 'bank'});
  if (step.kind === 'returned')
    return (
      <ReturnedStep
        step={step}
        onPickBank={toBanks}
        onConnect={onConnect}
        isStarting={isStarting}
        startFailure={startFailure}
        onImportInstead={onImportInstead}
      />
    );
  if (step.kind === 'confirm')
    return (
      <LayerStep title={`Connect ${step.bank.name}`} onBack={toBanks} backLocked={isStarting}>
        <Room>
          <ConfirmStep
            bank={step.bank}
            isStarting={isStarting}
            startFailure={startFailure}
            onContinue={() => onConnect(step.bank)}
          />
        </Room>
      </LayerStep>
    );
  const choosesCountry = step.kind === 'country';
  return (
    <LayerStep
      title={choosesCountry ? 'Choose a country' : 'Connect a bank'}
      onBack={choosesCountry ? toBanks : onBack}
    >
      <Room>
        <Choosing step={step} onStep={onStep} {...choosing} />
      </Room>
    </LayerStep>
  );
}

const Room = ({children}: {children: ReactNode}) => (
  <div className='flex min-h-picker-list flex-col'>{children}</div>
);

function Choosing({
  step,
  onStep,
  countryCode,
  onCountryCode,
  search,
  onSearch,
}: {step: Extract<ConnectStep, {kind: 'bank' | 'country'}>} & Pick<
  ConnectBankStepsProps,
  'onStep' | 'countryCode' | 'onCountryCode' | 'search' | 'onSearch'
>) {
  const read = useGetSupportedBanks(true);
  const {supportedBanks} = read;
  const failure = useHeldFailure(read, !supportedBanks);
  const {data: bankConnections} = useQuery({...bankConnectionsQueryOptions, enabled: false});

  const countries = useMemo(() => getCountryOptions(supportedBanks ?? []), [supportedBanks]);
  const country =
    countries.find((option) => option.code === countryCode) ??
    likelyCountry(countries, bankConnections?.map((connection) => connection.aspspCountry) ?? []);
  const banks = useMemo(
    () =>
      (supportedBanks ?? [])
        .filter((option) => option.country === country?.code)
        .sort((left, right) => left.name.localeCompare(right.name)),
    [country?.code, supportedBanks],
  );

  if (failure) return <FailedLoad showsCode title="Couldn't load banks" failure={failure} />;
  if (!supportedBanks) return <BankListBones />;
  if (!country)
    return (
      <StateBlock
        size='section'
        icon={<Landmark />}
        title='No banks are available to connect right now.'
      />
    );
  if (step.kind === 'country')
    return (
      <CountryList
        countries={countries}
        selected={country.code}
        onSelect={(code) => {
          if (code !== country.code) onSearch('');
          onCountryCode(code);
          onStep({kind: 'bank'});
        }}
      />
    );
  return (
    <BankList
      key={country.code}
      country={country}
      banks={banks}
      search={search}
      onSearch={(next) => {
        onCountryCode(country.code);
        onSearch(next);
      }}
      onChangeCountry={() => onStep({kind: 'country'})}
      onSelect={(bank) => {
        onCountryCode(country.code);
        onStep({kind: 'confirm', bank});
      }}
    />
  );
}

function likelyCountry(countries: CountryOption[], connected: string[]) {
  const counts = new Map<string, number>();
  for (const code of connected) counts.set(code, (counts.get(code) ?? 0) + 1);
  const fromConnections = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const fromBrowser = browserRegion((region) =>
    countries.some((country) => country.code === region),
  );
  const code = fromConnections ?? fromBrowser;
  return countries.find((country) => country.code === code) ?? countries[0];
}

function getCountryOptions(banks: BankConnectionAspsp[]): CountryOption[] {
  const counts = new Map<string, number>();
  for (const bank of banks) counts.set(bank.country, (counts.get(bank.country) ?? 0) + 1);
  return [...counts]
    .map(([code, bankCount]) => ({code, label: countryName(code), bankCount}))
    .sort((left, right) => left.label.localeCompare(right.label));
}
