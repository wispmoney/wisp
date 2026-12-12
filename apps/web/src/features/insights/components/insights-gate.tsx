import type {BankConnection} from '@wisp/contracts';
import {ArrowLeftRight, ChartNoAxesColumn, Shapes} from 'lucide-react';
import type {ReactNode} from 'react';

import {BandMessage} from '@/components/shared/band-message';
import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {SectionSkeleton} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {useOverview} from '@/features/dashboard/api/use-overview';
import {
  awaitingFirstFetch,
  isOnFirstFetch,
  onFirstFetch,
  withData,
} from '@/features/home/utils/first-fetch';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useLocalDate} from '@/hooks/use-local-date';

import {insightsRows} from '../utils/remembered-rows';

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: Shapes,
    title: 'Spending by category',
    detail: 'For any month or year',
  },
  {
    icon: ChartNoAxesColumn,
    title: 'Each month against your usual',
    detail: 'Once two full months are in',
  },
  {
    icon: ArrowLeftRight,
    title: 'What came in and what went out',
    detail: 'With your balance over time',
  },
];

/** An Insights page once there are figures to show; until then its title and what they wait for. */
export function InsightsGate({title, children}: {title: ReactNode; children: ReactNode}) {
  const reporting = useReportingCurrency();
  const {bankConnections, isError, error, refetch} = useGetAllBankConnections();
  const instead = (message: ReactNode) => (
    <>
      {title}
      <div className='mt-4 grid grid-cols-1 gap-8'>{message}</div>
    </>
  );
  if (!reportingCurrencyKnown(reporting)) return title;
  if (isError && !bankConnections)
    return instead(
      <LoadErrorState title="Couldn't load your banks" error={error} onRetry={refetch} />,
    );
  const connections = bankConnections?.filter(isConnectedBank);
  if (connections && withData(connections).length === 0)
    return instead(
      <>
        <AddFirstData />
        <FillsInList items={FILLS_IN} />
      </>,
    );
  if (reporting.data?.setupRequired && reporting.data.currency === null)
    return instead(<ReportingCurrencySetup variant='band' />);
  if (reporting.data?.recalculating)
    return instead(<RecalculatingTotals variant='band' currency={reporting.data.currency} />);
  if (connections && onFirstFetch(connections))
    return (
      <FirstFetch
        connections={connections}
        waiting={instead(<DataOnItsWay connections={connections.filter(isOnFirstFetch)} />)}
      >
        {children}
      </FirstFetch>
    );
  return children;
}

function FirstFetch({
  connections,
  waiting,
  children,
}: {
  connections: BankConnection[];
  waiting: ReactNode;
  children: ReactNode;
}) {
  const {overview, isError} = useOverview(useLocalDate());
  // Without the history to say whether any transaction exists, some other data is taken as in.
  const hasTransactions = isError || (overview ? overview.months.length > 0 : undefined);
  return awaitingFirstFetch(connections, hasTransactions) ? waiting : children;
}

function DataOnItsWay({connections}: {connections: BankConnection[]}) {
  const banks = [...new Set(connections.map(({aspspName}) => aspspName.trim()))];
  const named = banks.length === 1 ? `${banks[0]} is` : 'Your banks are';
  return (
    <>
      <BandMessage title='Your data is on its way'>
        {named} sending your transactions. Insights fills in as soon as they arrive, usually within
        a few minutes.
      </BandMessage>
      <SectionSkeleton title='By category' count={insightsRows().categories} still />
    </>
  );
}
