import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {ChevronRight, ListX, Loader, LogOut, Plus, Search, Unplug} from 'lucide-react';
import {type MouseEvent, useMemo, useState} from 'react';

import {BankConnectionLine} from '@/components/shared/bank-connection-line';
import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState} from '@/components/shared/state-message';
import {StepFrame} from '@/components/shared/step-frame';
import {Alert, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Skeleton} from '@/components/ui/skeleton';
import {cn} from '@/utils/cn';
import {browserRegion, countryName} from '@/utils/countries';
import {matchesSearch} from '@/utils/text-search';

import {bankConnectionsQueryOptions} from '../api/use-get-all-bank-connections';
import {supportedBanksQueryOptions, useGetSupportedBanks} from '../api/use-get-supported-banks';
import {BankWordmark} from './bank-wordmark';
import {
  COUNTRY_SHAPE,
  COUNTRY_TILE,
  CountryButton,
  type CountryOption,
  CountryStep,
  List,
  ROW,
  ROW_SHAPE,
  SearchField,
  countOf,
} from './picker-parts';

const prefetchedBanks = {...supportedBanksQueryOptions, meta: {background: true}};

export type ConnectingBank = Pick<BankConnectionAspsp, 'name' | 'country'>;

/** How the bank's redirect ended when nothing was connected. */
export type ReturnedResult = 'no_accounts' | 'cancelled' | 'error';

export type ConnectStep =
  | {kind: 'bank'}
  | {kind: 'country'}
  | {kind: 'confirm'; bank: BankConnectionAspsp}
  | {kind: 'returned'; result: ReturnedResult; bank: ConnectingBank | null};

export function ConnectBankSteps({
  step,
  onStep,
  countryCode,
  onCountryCode,
  onBack,
  onConnect,
  isStarting,
  startFailure,
  onImportInstead,
}: {
  step: ConnectStep;
  onStep: (step: ConnectStep) => void;
  countryCode: string | undefined;
  onCountryCode: (code: string) => void;
  onBack?: () => void;
  onConnect: (bank: ConnectingBank) => void | Promise<void>;
  isStarting: boolean;
  /** Why the last hand-off to the bank failed to start, shown on the step that tries again. */
  startFailure: string | null;
  onImportInstead?: () => void;
}) {
  const {supportedBanks, isPending, isError, error, refetch} = useGetSupportedBanks(true);
  // The pages already load the connections; read them without fetching again.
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

  if (step.kind === 'returned')
    return (
      <ReturnedStep
        step={step}
        onPickBank={() => onStep({kind: 'bank'})}
        onConnect={onConnect}
        isStarting={isStarting}
        startFailure={startFailure}
        onImportInstead={onImportInstead}
      />
    );

  const title = stepTitle(step);
  const backAction = () => {
    if (step.kind === 'bank') return onBack;
    if (isStarting) return undefined;
    return () => onStep({kind: 'bank'});
  };
  const stepBody = () => {
    // The chosen bank needs nothing from the list, so a later refresh of it never replaces Continue.
    if (step.kind === 'confirm')
      return (
        <ConfirmStep
          bank={step.bank}
          isStarting={isStarting}
          startFailure={startFailure}
          onContinue={() => void onConnect(step.bank)}
        />
      );
    if (isError)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load banks"
          error={error}
          onRetry={refetch}
        />
      );
    if (isPending) return <BankStepSkeleton />;
    if (!country)
      return (
        <p className='m-auto text-center text-body-small text-muted-foreground'>
          No banks are available to connect right now.
        </p>
      );
    if (step.kind === 'country')
      return (
        <CountryStep
          countries={countries}
          selected={country.code}
          onSelect={(code) => {
            onCountryCode(code);
            onStep({kind: 'bank'});
          }}
        />
      );
    return (
      <BankStep
        key={country.code}
        country={country}
        banks={banks}
        // Once the user searches or picks, a late guess from connected banks no longer moves the country.
        onInteract={() => onCountryCode(country.code)}
        onChangeCountry={() => onStep({kind: 'country'})}
        onSelect={(option) => {
          onCountryCode(country.code);
          onStep({kind: 'confirm', bank: option});
        }}
      />
    );
  };

  return (
    <StepFrame
      title={title}
      truncateTitle
      srDescription='Choose your bank, then approve access at the bank.'
      onBack={backAction()}

      backLabel={step.kind === 'bank' ? 'Back to Add data' : 'Back'}
      scroll={false}
      body={
        // On phones one height for every step and for loading; on desktop the sheet's own height.
        <div className='flex min-h-0 flex-col max-md:h-[min(68dvh,--spacing(128))] md:flex-1'>
          {stepBody()}
        </div>
      }
    />
  );
}

function stepTitle(step: ConnectStep) {
  if (step.kind === 'country') return 'Choose a country';
  if (step.kind === 'confirm') return `Connect ${step.bank.name}`;
  return 'Connect a bank';
}

export function ConnectBankButton({
  onClick,
  isStarting,
  className,
}: {
  onClick: (event: MouseEvent<HTMLElement>) => void;
  isStarting: boolean;
  className?: string;
}) {
  const queryClient = useQueryClient();
  return (
    <Button
      className={cn(
        'max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:whitespace-normal',
        className,
      )}
      disabled={isStarting}
      onClick={onClick}
      // Start loading the banks when the pointer or focus reaches the button, so they are often ready by the click.
      onPointerEnter={() => void queryClient.prefetchQuery(prefetchedBanks)}
      onFocus={() => void queryClient.prefetchQuery(prefetchedBanks)}
      data-testid='connect-bank-button'
    >
      {isStarting ? <Loader className='animate-slow-spin' /> : <Plus />}
      {isStarting ? 'Connecting…' : 'Connect a bank'}
    </Button>
  );
}

function ReturnedStep({
  step,
  onPickBank,
  onConnect,
  isStarting,
  startFailure,
  onImportInstead,
}: {
  step: Extract<ConnectStep, {kind: 'returned'}>;
  onPickBank: () => void;
  onConnect: (bank: ConnectingBank) => void | Promise<void>;
  isStarting: boolean;
  startFailure: string | null;
  onImportInstead?: () => void;
}) {
  const {result, bank} = step;
  const cancelled = result === 'cancelled';
  const copy = returnedCopy(result, bank);
  const Icon = copy.icon;
  return (
    <StepFrame
      title={copy.title}
      srDescription='Nothing was connected.'
      body={
        <div className='grid gap-3'>
          {startFailure && <FailureAlert>{startFailure}</FailureAlert>}
          <Alert role='alert' variant={copy.variant}>
            <Icon aria-hidden='true' />
            <AlertTitle>{copy.alertTitle}</AlertTitle>
            <AlertDescription className='wrap-anywhere'>{copy.description}</AlertDescription>
          </Alert>
        </div>
      }
      footer={
        <>
          {!cancelled && onImportInstead && (
            <Button
              variant='ghost'
              disabled={isStarting}
              onClick={onImportInstead}
              className='order-3 md:order-1 md:mr-auto md:-ml-4'
            >
              Import a file instead
            </Button>
          )}
          <Button
            variant={bank ? 'outline' : 'default'}
            disabled={isStarting}
            onClick={onPickBank}
            className='order-2'
          >
            {bank ? 'Choose another bank' : 'Choose a bank'}
          </Button>
          {bank && (
            <Button
              disabled={isStarting}
              onClick={() => void onConnect(bank)}
              className='order-1 h-auto min-h-8 wrap-anywhere whitespace-normal max-md:min-h-11 md:order-3'
            >
              {isStarting ? <PendingLabel>Taking you to {bank.name}…</PendingLabel> : 'Try again'}
            </Button>
          )}
        </>
      }
    />
  );
}

function returnedCopy(result: ReturnedResult, bank: ConnectingBank | null) {
  const shownName = bank?.name ?? 'Your bank';
  switch (result) {
    case 'cancelled':
      return {
        title: `You didn't finish at ${bank?.name ?? 'your bank'}`,
        variant: 'warning',
        icon: LogOut,
        alertTitle: 'Nothing was connected',
        description: `You left ${bank ? `${bank.name}'s` : "your bank's"} site before approving access.`,
      } as const;
    case 'no_accounts':
      return {
        title: `${shownName} didn't share any accounts`,
        variant: 'warning',
        icon: ListX,
        alertTitle: 'Nothing was connected',
        description: 'Try again and choose at least one account to share.',
      } as const;
    case 'error':
      return {
        title: `${shownName} didn't connect`,
        variant: 'destructive',
        icon: Unplug,
        alertTitle: "Couldn't finish the connection",
        description: 'Nothing was connected. Try again in a moment.',
      } as const;
  }
}

function BankStep({
  country,
  banks,
  onInteract,
  onChangeCountry,
  onSelect,
}: {
  country: CountryOption;
  banks: BankConnectionAspsp[];
  onInteract: () => void;
  onChangeCountry: () => void;
  onSelect: (bank: BankConnectionAspsp) => void;
}) {
  const [query, setQuery] = useState('');
  const shown = banks.filter((bank) => matchesSearch(bank.name, query));
  return (
    <>
      <CountryButton
        code={country.code}
        label={country.label}
        onClick={onChangeCountry}
        testId='bank-connection-country'
      />
      <SearchField
        value={query}
        onChange={(value) => {
          onInteract();
          setQuery(value);
        }}
        label={`Search banks in ${country.label}`}
        placeholder={`Search ${countOf(banks.length, 'bank', 'banks')}`}
      />
      <List empty={shown.length === 0 ? `No bank called "${query}" in ${country.label}` : null}>
        {shown.map((bank) => (
          <li key={`${bank.country}:${bank.name}`}>
            <button type='button' className={ROW} onClick={() => onSelect(bank)}>
              <BankWordmark bank={bank} />
              <span className='min-w-0 truncate text-body'>{bank.name}</span>
              <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
            </button>
          </li>
        ))}
      </List>
    </>
  );
}

const SKELETON_NAME_WIDTHS = ['w-32', 'w-40', 'w-24', 'w-36', 'w-28', 'w-44', 'w-32', 'w-24'];

function BankStepSkeleton() {
  return (
    <div role='status' className='flex min-h-0 flex-1 flex-col'>
      <span className='sr-only'>Loading banks…</span>
      <div
        aria-hidden='true'
        className='flex min-h-0 flex-1 flex-col'
        data-testid='bank-step-skeleton'
      >
        <div className={COUNTRY_SHAPE}>
          <Skeleton className={COUNTRY_TILE} />
          <Skeleton className='h-4 w-24' />
          <span className='ml-auto text-muted-foreground'>Change</span>
        </div>
        <div className='relative mb-2'>
          <Search className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground' />
          <Input disabled tabIndex={-1} placeholder='Search banks' className='h-11 pl-9' />
        </div>
        {/* The list's own insets, without its scroll area: the rows past the sheet's end are cut off. */}
        <div className='-mx-2 min-h-0 flex-1 overflow-hidden'>
          <ul className='grid pr-5 pl-2'>
            {SKELETON_NAME_WIDTHS.map((width, index) => (
              <li key={index} className={ROW_SHAPE}>
                <Skeleton className='h-9 w-28' />
                <Skeleton className={cn('h-4 max-w-full', width)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function ConfirmStep({
  bank,
  isStarting,
  startFailure,
  onContinue,
}: {
  bank: BankConnectionAspsp;
  isStarting: boolean;
  startFailure: string | null;
  onContinue: () => void;
}) {
  return (
    // Scrolls on a short screen, so a failure above Continue never pushes it out of reach. The content box fills the
    // area as a column, so the bank sits centred above the actions.
    <ScrollArea
      type='auto'
      data-testid='bank-connection-confirm-scroll-area'
      className='grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] [&>[data-radix-scroll-area-viewport]]:min-h-0 [&>[data-radix-scroll-area-viewport]>div]:flex! [&>[data-radix-scroll-area-viewport]>div]:min-h-full [&>[data-radix-scroll-area-viewport]>div]:flex-col'
    >
      <div className='grid flex-1 content-center justify-items-center gap-3 text-center'>
        <BankWordmark bank={bank} size='lg' />
        <p className='text-body-small text-muted-foreground'>{countryName(bank.country)}</p>
      </div>
      <div className='grid gap-2'>
        {startFailure && <FailureAlert>{startFailure}</FailureAlert>}
        <Button
          onClick={onContinue}
          disabled={isStarting}
          className='h-auto min-h-11 w-full py-2 wrap-anywhere whitespace-normal'
          data-testid='bank-connection-confirm'
        >
          {isStarting ? (
            <PendingLabel>Taking you to {bank.name}…</PendingLabel>
          ) : (
            `Continue to ${bank.name}`
          )}
        </Button>
        <p className='text-center text-body-small wrap-anywhere text-muted-foreground'>
          You approve access at {bank.name}, then come back here.
        </p>
        <BankConnectionLine className='text-center' />
      </div>
    </ScrollArea>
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
