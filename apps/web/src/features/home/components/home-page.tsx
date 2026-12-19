import type {BankConnection} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PageHeader} from '@/components/shared/layout/page-header';
import {SectionSkeleton} from '@/components/shared/page-section';
import {AccountsButton, AddDataButton, ProfileButton} from '@/components/shell/app-nav';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {useLatestTransactions} from '../api/use-home-reads';
import {awaitingFirstFetch, isOnFirstFetch, onFirstFetch, withData} from '../utils/first-fetch';
import {greeting} from '../utils/greeting';
import {latestRows} from '../utils/section-counts';
import {HomeSections} from './home-sections';
import {ABOVE_PINNED_BAND} from './month-band';
import {NoDataHome} from './no-data-home';

export function HomePage() {
  const name = useCurrentAccount({skipFetch: true}).currentAccount?.name.trim().split(/\s+/)[0];
  return (
    <AppBodyLayout>
      <PageHeader pinned className={ABOVE_PINNED_BAND}>
        <h1 className='min-w-0 truncate text-page-title'>
          {name ? `${greeting(new Date())}, ${name}` : 'Home'}
        </h1>
        <AddDataButton className='ml-auto' />
        <AccountsButton className='wide:hidden' />
        <ProfileButton className='wide:hidden' />
      </PageHeader>
      {/* Not a grid: a pinned grid item can't leave its row. */}
      <div className='flex flex-col gap-8 pt-4'>
        <HomeBody />
      </div>
    </AppBodyLayout>
  );
}

function HomeBody() {
  const reporting = useReportingCurrency();
  const {bankConnections, isError, error, refetch} = useGetAllBankConnections();
  const connections = bankConnections?.filter(isConnectedBank);
  if (connections && withData(connections).length === 0) return <NoDataHome />;

  const known = reportingCurrencyKnown(reporting);
  const {data: settings} = reporting;
  const sections = (band?: ReactNode) => (
    <HomeSections
      connections={connections}
      failure={isError && !connections ? {error, retry: () => refetch()} : undefined}
      currency={settings?.currency}
      known={known}
      band={band}
    />
  );
  if (known && settings?.setupRequired && settings.currency === null)
    return sections(<ReportingCurrencySetup variant='band' />);
  if (known && settings?.recalculating)
    return sections(<RecalculatingTotals variant='band' currency={settings.currency} />);
  if (connections && onFirstFetch(connections))
    return <FirstFetch connections={connections}>{sections()}</FirstFetch>;
  return (
    <>
      <ReportingCurrencySetup variant='band' />
      {sections()}
    </>
  );
}

function FirstFetch({connections, children}: {connections: BankConnection[]; children: ReactNode}) {
  const {data, isError} = useLatestTransactions();
  // Without the newest transactions to say whether any exist, some other data is taken as in.
  const hasTransactions = isError || (data && data.total > 0);
  return awaitingFirstFetch(connections, hasTransactions) ? (
    <>
      <DataOnItsWay page='Home' connections={connections.filter(isOnFirstFetch)} />
      <SectionSkeleton
        title='Latest transactions'
        count={latestRows({standsOut: 0, due: 1})}
        still
      />
    </>
  ) : (
    children
  );
}
