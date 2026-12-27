import {getRouteApi} from '@tanstack/react-router';
import {useEffect} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {useStartData} from '@/features/add-data/use-start-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {awaitingFirstFetch, isArriving, isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {
  asksForCurrency,
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {CurrencyNote} from '@/features/reporting-currency/components/currency-note';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useCurrencyNote} from '@/features/reporting-currency/hooks/use-currency-note';
import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useNow} from '@/hooks/use-now';
import {useOpenerLinks} from '@/hooks/use-opener';
import {writeStorage} from '@/utils/storage';

import {type HomePeriod, useHomePeriod} from '../hooks/use-home-period';
import {BalanceButton} from './balance-summary';
import {HomeOutline} from './home-outline';
import {HomeSections} from './home-sections';

const route = getRouteApi('/');

export function HomePage() {
  const now = useNow();
  const wide = useWide();
  const profile = useOpenerLinks('title')('settings', {to: '/settings'});
  const {bankConnections} = useGetAllBankConnections();
  const start = useHomeStart();
  const banks = bankConnections?.filter(isConnectedBank);
  const isArrivingFirst = banks !== undefined && banks.length > 0 && banks.every(isArriving);
  useForgetSectionLayout();
  return (
    <PageFrame
      className='mb-6'
      phoneRow={
        <>
          <BalanceButton
            connections={isArrivingFirst ? undefined : banks}
            recalculating={start.settings?.recalculating}
            failure={wide || start.connections ? undefined : start.failure}
            now={now}
          />
          <AddDataButton className='ml-auto' />
          <ProfileButton
            data-opener-part='title'
            data-report-opener={profile['data-report-opener']}
            onClick={profile.onClick}
            className='wide:hidden'
          />
        </>
      }
    >
      <h1 className='sr-only'>Home</h1>
      <WaitingPage name='Home'>
        <HomeBody start={start} />
      </WaitingPage>
    </PageFrame>
  );
}

function useForgetSectionLayout() {
  const accountId = useCurrentAccountId();
  useEffect(() => {
    if (accountId) writeStorage('local', `wisp-home-sections:${accountId}`, null);
  }, [accountId]);
}

function useHomeStart() {
  const reporting = useReportingCurrency();
  const connectionsRead = useGetAllBankConnections();
  const {isEmpty, mayBeEmpty, isHeld, connections} = useStartData();
  const known = reportingCurrencyKnown(reporting) && !isHeld;
  const failure = useHeldFailure(
    {...connectionsRead, data: connections},
    {
      section: {missing: !connections || !known, reads: [reporting]},
    },
  );
  return {
    settings: reporting.data,
    connectionsRead,
    isEmpty,
    mayBeEmpty,
    connections,
    known,
    failure,
  };
}

type Start = ReturnType<typeof useHomeStart>;

function HomeBody({start}: {start: Start}) {
  const chosen = useHomePeriod(route.useSearch());
  const now = useNow();
  const {settings, known, isEmpty} = start;
  const outline = {now, chosen};
  if (isEmpty)
    return <HomeOutline {...outline} look='still' message={<AddFirstData page='home' />} />;
  if (known && settings?.setupRequired && settings.currency === null)
    return <HomeOutline {...outline} look='still' message={<ReportingCurrencySetup />} />;
  return <HomeWithData start={start} chosen={chosen} />;
}

function HomeWithData({
  start: {settings, connectionsRead, mayBeEmpty, connections, known, failure},
  chosen,
}: {
  start: Start;
  chosen: HomePeriod;
}) {
  const now = useNow();
  const isOnline = useIsOnline();
  const search = route.useSearch();
  const {data, isError} = useSpendingReading(chosen.calendar.today, {
    ...chosen.scope,
    accounts: undefined,
  });
  const note = useCurrencyNote();
  const recalculating = known && isOnline && settings?.recalculating === true;
  const hasHiddenAccount = connections?.some(({bankAccounts}) =>
    bankAccounts.some(({isHidden}) => isHidden),
  );
  const fetching = connections?.filter(isOnFirstFetch) ?? [];
  const mayHaveTransactions =
    recalculating || isError || data?.firstDate !== null || hasHiddenAccount;
  if (isOnline && awaitingFirstFetch(fetching, mayHaveTransactions))
    return (
      <HomeOutline
        now={now}
        chosen={chosen}
        look={fetching.some(isArriving) ? 'sweep' : 'still'}
        message={<FirstFetchMessage connections={fetching} />}
      />
    );
  const messageOf = () => {
    if (recalculating) return <RecalculatingTotals currency={settings.currency} />;
    if (!known || !settings || fetching.length > 0) return undefined;
    return asksForCurrency(settings) ? (
      <ReportingCurrencySetup />
    ) : (
      note && <CurrencyNote {...note} />
    );
  };
  return (
    <HomeSections
      connections={connections}
      connectionsRead={connectionsRead}
      failure={failure}
      known={known}
      recalculating={recalculating}
      message={messageOf()}
      search={search}
      chosen={chosen}
      mayBeEmpty={mayBeEmpty}
    />
  );
}
