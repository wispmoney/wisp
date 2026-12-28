import {getRouteApi} from '@tanstack/react-router';
import type {ReportingCurrency} from '@wisp/contracts';
import {useEffect} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {useStartData} from '@/features/add-data/use-start-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {awaitingFirstFetch, isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useNow} from '@/hooks/use-now';
import {useOpenerLinks} from '@/hooks/use-opener';
import type {FirstHome} from '@/utils/first-home';
import {writeStorage} from '@/utils/storage';

import {useFirstHome} from '../hooks/use-first-home';
import {useHomePeriod} from '../hooks/use-home-period';
import {latestRows} from '../utils/section-counts';
import {BalanceButton} from './balance-summary';
import {LoadingSection} from './home-section';
import {HomeSections} from './home-sections';
import {HomeStack} from './home-stack';
import {NoDataHome} from './no-data-home';

const route = getRouteApi('/');

export function HomePage() {
  const now = useNow();
  const wide = useWide();
  const profile = useOpenerLinks('title')('settings', {to: '/settings'});
  const {bankConnections} = useGetAllBankConnections();
  const start = useHomeStart();
  const firstHome = useFirstHome();
  useForgetSectionLayout();
  return (
    <PageFrame
      className='mb-6'
      phoneRow={
        <>
          <BalanceButton
            connections={bankConnections?.filter(isConnectedBank)}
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
        <HomeBody start={start} firstHome={firstHome} />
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

type HomeStart = ReturnType<typeof useHomeStart>;

function HomeBody({start, firstHome}: {start: HomeStart; firstHome: FirstHome | null}) {
  return start.isEmpty ? <NoDataHome /> : <HomeWithData {...start} firstHome={firstHome} />;
}

function HomeWithData({
  settings,
  connectionsRead,
  mayBeEmpty,
  connections,
  known,
  failure,
  firstHome,
}: HomeStart & {firstHome: FirstHome | null}) {
  const wide = useWide();
  const search = route.useSearch();
  const chosen = useHomePeriod(search);
  const {data, isError} = useSpendingReading(chosen.calendar.today, {
    ...chosen.scope,
    accounts: undefined,
  });
  const band = bandOf(known ? settings : undefined);
  const fetching = band ? [] : (connections ?? []).filter(isOnFirstFetch);
  const hasHiddenAccount = connections?.some(({bankAccounts}) =>
    bankAccounts.some(({isHidden}) => isHidden),
  );
  const mayHaveTransactions = isError || data?.firstDate !== null || hasHiddenAccount;
  if (awaitingFirstFetch(fetching, mayHaveTransactions))
    return (
      <HomeStack startsWithText>
        <DataOnItsWay page='Home' connections={fetching} />
        <LoadingSection part='latest' count={latestRows(wide)} still />
      </HomeStack>
    );
  const asksCurrency = !band && fetching.length === 0;
  return (
    <HomeStack startsWithText={asksCurrency && settings?.setupRequired}>
      {asksCurrency && <ReportingCurrencySetup />}
      <HomeSections
        connections={connections}
        connectionsRead={connectionsRead}
        failure={failure}
        known={known}
        band={band}
        search={search}
        chosen={chosen}
        mayBeEmpty={mayBeEmpty}
        firstHome={firstHome}
      />
    </HomeStack>
  );
}

function bandOf(settings: ReportingCurrency | undefined) {
  if (settings?.setupRequired && settings.currency === null) return <ReportingCurrencySetup />;
  if (settings?.recalculating) return <RecalculatingTotals currency={settings.currency} />;
  return undefined;
}
