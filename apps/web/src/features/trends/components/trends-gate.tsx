import type {BankConnection} from '@wisp/contracts';
import {ArrowLeftRight, ChartNoAxesColumn, Shapes} from 'lucide-react';
import type {ReactNode} from 'react';

import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {StillSection} from '@/components/shared/still-section';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {useStartData} from '@/features/add-data/use-start-data';
import {
  awaitingFirstFetch,
  isOnFirstFetch,
  onFirstFetch,
} from '@/features/banking/utils/first-fetch';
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

type GateProps = {title: ReactNode; children: ReactNode};

export function InsightsGate(props: GateProps) {
  return (
    <WaitingPage name='Trends'>
      <Gate {...props} />
    </WaitingPage>
  );
}

function Gate({title, children}: GateProps) {
  const reporting = useReportingCurrency();
  const {isEmpty, connections} = useStartData();
  const instead = (message: ReactNode) => (
    <>
      {title}
      <div className='mt-4 grid grid-cols-1 gap-8'>{message}</div>
    </>
  );
  if (isEmpty)
    return instead(
      <>
        <AddFirstData />
        <FillsInList items={FILLS_IN} />
      </>,
    );
  if (reporting.data?.setupRequired && reporting.data.currency === null)
    return instead(<ReportingCurrencySetup />);
  if (reporting.data?.recalculating)
    return instead(<RecalculatingTotals currency={reporting.data.currency} />);
  if (connections && onFirstFetch(connections))
    return (
      <FirstFetch
        connections={connections}
        waiting={instead(
          <>
            <DataOnItsWay page='Trends' connections={connections.filter(isOnFirstFetch)} />
            <StillSection title='By category' count={insightsRows().categories} />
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
  const hasTransactions = isError || (history ? history.months.length > 0 : undefined);
  return awaitingFirstFetch(connections, hasTransactions) ? waiting : children;
}
