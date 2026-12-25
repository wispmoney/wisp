import {getRouteApi} from '@tanstack/react-router';
import type {BankConnection, ReportingCurrency} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {useAddData} from '@/features/add-data/use-add-data';
import {useAskedImport} from '@/features/add-data/use-asked-import';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {
  awaitingFirstFetch,
  isOnFirstFetch,
  onFirstFetch,
  withData,
} from '@/features/banking/utils/first-fetch';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useNow} from '@/hooks/use-now';

import {useLatestTransactions} from '../api/use-home-reads';
import {useHomeLinks} from '../hooks/use-home-opener';
import {latestRows} from '../utils/section-counts';
import {BalanceButton} from './balance-summary';
import {LoadingSection} from './home-section';
import {HomeSections} from './home-sections';
import {HomeStack} from './home-stack';
import {NoDataHome} from './no-data-home';

const route = getRouteApi('/');

export function HomePage() {
  const now = useNow();
  const profile = useHomeLinks('title')('settings', {to: '/settings'});
  const {bankConnections} = useGetAllBankConnections();
  return (
    <PageFrame
      className='mb-6'
      phoneRow={
        <>
          <BalanceButton connections={bankConnections?.filter(isConnectedBank)} now={now} />
          <AddDataButton className='ml-auto' />
          <ProfileButton
            data-home-part='title'
            data-report-opener={profile['data-report-opener']}
            onClick={profile.onClick}
            className='wide:hidden'
          />
        </>
      }
    >
      <h1 tabIndex={-1} className='sr-only'>
        Home
      </h1>
      <WaitingPage name='Home'>
        <HomeBody />
      </WaitingPage>
    </PageFrame>
  );
}

function HomeBody() {
  const search = route.useSearch();
  const reporting = useReportingCurrency();
  const {bankConnections, isPending, ...connectionsRead} = useGetAllBankConnections();
  useAskedImport({isHomeSettled: !isPending});
  const {awaitsImportAnswer} = useAddData();
  const answered = bankConnections?.filter(isConnectedBank);
  const isEmpty = answered !== undefined && withData(answered).length === 0;
  const isEmptyHeld = isEmpty && awaitsImportAnswer;
  const connections = isEmptyHeld ? undefined : answered;
  const known = reportingCurrencyKnown(reporting) && !isEmptyHeld;
  const failure = useHeldFailure(connectionsRead, !connections, {
    section: {missing: !connections || !known, reads: [reporting]},
  });
  if (isEmpty && !isEmptyHeld) return <NoDataHome />;

  const {data: settings} = reporting;
  const band = bandOf(known ? settings : undefined);
  const sections = (
    <HomeSections
      connections={connections}
      connectionsRead={connectionsRead}
      failure={failure}
      known={known}
      band={band}
      search={search}
    />
  );
  if (!band && connections && onFirstFetch(connections))
    return <FirstFetch connections={connections}>{sections}</FirstFetch>;
  return (
    <HomeStack startsWithText={!band && settings?.setupRequired}>
      {!band && <ReportingCurrencySetup />}
      {sections}
    </HomeStack>
  );
}

function bandOf(settings: ReportingCurrency | undefined) {
  if (settings?.setupRequired && settings.currency === null) return <ReportingCurrencySetup />;
  if (settings?.recalculating) return <RecalculatingTotals currency={settings.currency} />;
  return undefined;
}

function FirstFetch({connections, children}: {connections: BankConnection[]; children: ReactNode}) {
  const {data, isError} = useLatestTransactions();
  const hasTransactions = isError || (data && data.total > 0);
  return awaitingFirstFetch(connections, hasTransactions) ? (
    <HomeStack startsWithText>
      <DataOnItsWay page='Home' connections={connections.filter(isOnFirstFetch)} />
      <LoadingSection part='latest' count={latestRows({standsOut: 0, due: 1})} still />
    </HomeStack>
  ) : (
    children
  );
}
