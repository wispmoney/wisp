import type {BankConnection} from '@wisp/contracts';
import {ArrowLeftRight, ChartNoAxesColumn, Shapes} from 'lucide-react';
import type {ReactNode} from 'react';

import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {SectionSkeleton} from '@/components/shared/page-section';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {
  awaitingFirstFetch,
  isOnFirstFetch,
  onFirstFetch,
  withData,
} from '@/features/home/utils/first-fetch';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useLocalDate} from '@/hooks/use-local-date';

import {useHistoryMonths} from '../api/use-history-months';
import {insightsRows} from '../utils/remembered-rows';

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: Shapes,
    title: 'Spending by category',
    detail: 'For any month or year',
  },
  {
    icon: ChartNoAxesColumn,
    title: 'Each month compared with usual',
    detail: 'After two full months of data',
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
  // When it fails the sections still load on their own.
  const {bankConnections} = useGetAllBankConnections();
  const instead = (message: ReactNode) => (
    <>
      {title}
      <div className='mt-4 grid grid-cols-1 gap-8'>{message}</div>
    </>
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
        waiting={instead(
          <>
            <DataOnItsWay page='Insights' connections={connections.filter(isOnFirstFetch)} />
            <SectionSkeleton title='By category' count={insightsRows().categories} still />
          </>,
        )}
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
  const {history, isError} = useHistoryMonths(useLocalDate());
  // Without the history to say whether any transaction exists, some other data is taken as in.
  const hasTransactions = isError || (history ? history.months.length > 0 : undefined);
  return awaitingFirstFetch(connections, hasTransactions) ? waiting : children;
}
