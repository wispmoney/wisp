import {useQuery} from '@tanstack/react-query';
import type {RecurringSeriesDirection} from '@wisp/contracts';
import {CalendarDays, Repeat, Wallet} from 'lucide-react';
import {type ReactNode, useCallback, useEffect, useMemo, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {StateBlock} from '@/components/core/state-block';
import {DataOnItsWay} from '@/components/shared/data-on-its-way';
import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {useStartData} from '@/features/add-data/use-start-data';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {awaitingFirstFetch, isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {
  moneyFiguresReady,
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useHasRail} from '@/hooks/use-has-rail';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';

import {expectedPaymentsQueryOptions} from '../api/expected-payments';
import {useOpenSeries} from '../hooks/use-open-series';
import {useUpcomingAddress} from '../hooks/use-upcoming-address';
import type {RecurringSearch} from '../types/recurring-search';
import {itemsOn, scheduleOf, windowOf} from '../utils/schedule';
import {AllRecurring, AllRecurringBones} from './all-recurring';
import {SchedulePage} from './schedule-page';
import {SeriesPanel} from './series-panel';
import {UpcomingFrame} from './upcoming-frame';

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: CalendarDays,
    title: 'Bills due in the next 30 days',
    detail: 'On a calendar and in a list',
  },
  {icon: Wallet, title: 'What is left to pay this month', detail: 'And what you already paid'},
  {icon: Repeat, title: 'Every recurring payment', detail: 'With its cost per month and year'},
];

type Address = ReturnType<typeof useUpcomingAddress>;
type PageProps = {search: RecurringSearch; address: Address};

export function UpcomingPage({search}: {search: RecurringSearch}) {
  const address = useUpcomingAddress(search);
  return (
    <WaitingPage name='Upcoming'>
      <Gate search={search} address={address} />
    </WaitingPage>
  );
}

function Message({children}: {children: ReactNode}) {
  return (
    <UpcomingFrame>
      <div className='mt-4 grid grid-cols-1 gap-8'>{children}</div>
    </UpcomingFrame>
  );
}

function Gate(props: PageProps) {
  const reporting = useReportingCurrency();
  const {isEmpty} = useStartData();
  const {data: settings} = reporting;
  if (isEmpty)
    return (
      <Message>
        <AddFirstData />
        <FillsInList items={FILLS_IN} />
      </Message>
    );
  if (settings?.setupRequired && settings.currency === null)
    return (
      <Message>
        <ReportingCurrencySetup />
      </Message>
    );
  if (settings?.recalculating)
    return (
      <Message>
        <RecalculatingTotals currency={settings.currency} />
      </Message>
    );
  if (!moneyFiguresReady(reporting)) return <Loading {...props} />;
  return <Recurring {...props} />;
}

const NO_ROWS = {openKey: null, onOpen: () => undefined};
const noBanks = () => [];

function Loading({search, address}: PageProps) {
  const today = useLocalDate();
  if (address.isAll)
    return (
      <UpcomingFrame title={{onBack: address.leaveAll}}>
        <AllRecurringBones />
      </UpcomingFrame>
    );
  return (
    <SchedulePage
      schedule={undefined}
      currency={null}
      today={today}
      search={search}
      onShow={address.show}
      title={{onAll: address.openAll, waits: true}}
      lateFrom={undefined}
      onLateShown={() => undefined}
      awaited={noBanks}
      rows={NO_ROWS}
      hidesList={false}
    />
  );
}

function Recurring({search, address}: PageProps) {
  const {change, openSeries, closeSeries, returnFocus, show, openAll, leaveAll, isAll} = address;
  const today = useLocalDate();
  const hasRail = useHasRail();
  const {mayBeEmpty, connections} = useStartData();
  const listsRead = useGetRecurringSeries(today);
  const expectedRead = useQuery(expectedPaymentsQueryOptions({asOf: today, ...windowOf(today)}));
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
  const lists = listsRead.data;
  const expected = expectedRead.data;
  const awaited = useAwaitedBanks({today, coverage, scope: lists?.scope});
  const failure = useHeldFailure(listsRead, !lists, {
    section: {missing: !lists || !expected, reads: [expectedRead]},
  });

  const all = useMemo(
    () => (lists ? [...lists.expenses.series, ...lists.income.series] : []),
    [lists],
  );
  const listsSettled = !!lists && listsRead.isFetchedAfterMount && listsRead.fetchStatus === 'idle';
  const onMoved = useCallback(
    (key: string | undefined) =>
      change(key ? {series: key} : {series: undefined, payment: undefined}),
    [change],
  );
  const opened = useOpenSeries({all, settled: listsSettled, asked: search.series, onMoved});

  const accepted = useFiguresCurrencyAccepted();
  const isOldCurrency =
    all.length > 0 &&
    [lists?.expenses, lists?.income, expected].some(
      (figures) => figures && !accepted(figures.baseCurrency),
    );
  const schedule = useMemo(
    () => (lists && expected && !isOldCurrency ? scheduleOf(lists, expected) : undefined),
    [lists, expected, isOldCurrency],
  );
  const [lateFrom, setLateFrom] = useState<RecurringSeriesDirection>();
  const clearLate = useCallback(() => setLateFrom(undefined), []);

  const direction = search.kind === 'income' ? 'INCOME' : 'EXPENSE';
  const isDayGone =
    schedule !== undefined &&
    search.day !== undefined &&
    itemsOn(schedule[direction], search.day).length === 0;
  const isSettled =
    listsSettled && expectedRead.isFetchedAfterMount && expectedRead.fetchStatus === 'idle';
  const dropsDay = isSettled && isDayGone;
  useEffect(() => {
    if (dropsDay) change({day: undefined});
  }, [dropsDay, change]);
  usePageContent(schedule !== undefined);

  if (failure)
    return (
      <UpcomingFrame title={isAll ? {onBack: leaveAll} : {}}>
        <FailedLoad
          size='page'
          showsCode
          title="Couldn't load recurring payments"
          failure={failure}
        />
      </UpcomingFrame>
    );
  if (!lists || !schedule || (all.length === 0 && mayBeEmpty))
    return <Loading search={search} address={address} />;
  if (all.length === 0 && connections && awaitingFirstFetch(connections, undefined))
    return (
      <Message>
        <DataOnItsWay page='Upcoming' connections={connections.filter(isOnFirstFetch)} />
      </Message>
    );
  if (all.length === 0)
    return (
      <UpcomingFrame>
        <StateBlock
          icon={<Repeat />}
          title='No recurring payments found yet'
          detail='Payments to the same place on a regular rhythm show up here. Most patterns need at least three payments. A yearly payment of the same amount counts after two, unless both are everyday shopping, it goes to a person, or you pay that merchant often in between.'
        />
      </UpcomingFrame>
    );

  const {baseCurrency} = lists.expenses;
  const rows = {openKey: opened?.series.key ?? null, onOpen: openSeries};
  const late = schedule.EXPENSE.late.length + schedule.INCOME.late.length;
  const onLate = () => {
    const from = schedule[direction].late.length > 0 ? direction : otherOf(direction);
    if (isAll || from !== direction || opened)
      show({
        view: undefined,
        kind: from === 'INCOME' ? 'income' : undefined,
        ...((isAll || from !== direction) && {day: undefined}),
      });
    setLateFrom(from);
  };
  const panel = (
    <SeriesPanel
      shown={opened}
      baseCurrency={baseCurrency}
      asOf={today}
      onClose={closeSeries}
      returnFocus={returnFocus}
      paymentId={search.payment ?? null}
      onPayment={(payment) => change({payment: payment ?? undefined})}
    />
  );

  if (isAll)
    return (
      <>
        <UpcomingFrame title={{late, onLate, onBack: leaveAll}}>
          <AllRecurring lists={lists} today={today} rows={rows} />
        </UpcomingFrame>
        {panel}
      </>
    );
  return (
    <SchedulePage
      schedule={schedule}
      currency={baseCurrency}
      today={today}
      search={search}
      onShow={show}
      title={{late, onLate, onAll: openAll}}
      lateFrom={lateFrom}
      onLateShown={clearLate}
      awaited={awaited}
      rows={rows}
      hidesList={hasRail && opened !== null}
      panel={panel}
    />
  );
}

const otherOf = (direction: RecurringSeriesDirection) =>
  direction === 'INCOME' ? 'EXPENSE' : 'INCOME';
