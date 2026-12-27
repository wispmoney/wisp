import {useQuery} from '@tanstack/react-query';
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
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';

import {useUpcomingAnswers} from '../api/upcoming-answers';
import {useOpenSeries} from '../hooks/use-open-series';
import {preloadPanelContent} from '../hooks/use-panel-content';
import {useUpcomingAddress} from '../hooks/use-upcoming-address';
import type {RecurringSearch} from '../types/recurring-search';
import {itemsOn, scheduleOf, withoutHidden} from '../utils/schedule';
import {AllRecurring} from './all-recurring';
import {SchedulePage} from './schedule-page';
import {SeriesPanel} from './series-panel';
import {UpcomingFrame} from './upcoming-frame';

const AFTER_FIRST_VIEW_MS = 1000;

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: CalendarDays,
    title: 'Bills due in the next 30 days',
    detail: 'On a calendar and in a list',
  },
  {
    icon: Wallet,
    title: 'What is left to pay this month',
    detail: 'At the end of the list, with what you already paid',
  },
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
  return <Recurring isReady={moneyFiguresReady(reporting)} {...props} />;
}

function Recurring({isReady, search, address}: PageProps & {isReady: boolean}) {
  const {change, openSeries, showPayment, closePanel, pressAll, show} = address;
  const {view} = search;
  const today = useLocalDate();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const {mayBeEmpty, connections} = useStartData();
  const {lists, newestLists, answers, read, listsRead, isSettled} = useUpcomingAnswers(today, {
    enabled: isReady,
    readsLists: view !== undefined,
  });
  const coverage = useQuery(dataCoverageQueryOptions(today));
  const awaited = useAwaitedBanks({today, coverage, scope: lists?.scope});
  const failure = useHeldFailure(read);
  const listsFailure = useHeldFailure({...listsRead, data: lists});

  const all = useMemo(
    () => (lists ? [...lists.expenses.series, ...lists.income.series] : []),
    [lists],
  );
  const onMoved = useCallback(
    (key: string | undefined) =>
      change(key ? {series: key} : {series: undefined, payment: undefined}),
    [change],
  );
  const opened = useOpenSeries({all, settled: isSettled, asked: search.series, onMoved});

  const accepted = useFiguresCurrencyAccepted();
  const isAccepted = (figures: {baseCurrency: string | null}[]) =>
    all.length === 0 || figures.every(({baseCurrency}) => accepted(baseCurrency));
  const areListsAccepted = lists !== undefined && isAccepted([lists.expenses, lists.income]);
  const areAnswersAccepted =
    answers !== undefined &&
    isAccepted([answers.lists.expenses, answers.lists.income, answers.expected]);
  const schedule = useMemo(
    () =>
      answers && areAnswersAccepted
        ? scheduleOf(withoutHidden(answers.lists, newestLists), answers.expected)
        : undefined,
    [answers, areAnswersAccepted, newestLists],
  );

  const direction = search.kind === 'income' ? 'INCOME' : 'EXPENSE';
  const isDayGone =
    schedule !== undefined &&
    search.day !== undefined &&
    itemsOn(schedule[direction], search.day).length === 0;
  const dropsDay = isSettled && isDayGone;
  useEffect(() => {
    if (dropsDay) change({day: undefined});
  }, [dropsDay, change]);
  const isRead = schedule !== undefined;
  usePageContent(isRead);
  const namesPayment = search.series !== undefined;
  useEffect(() => {
    if (namesPayment) preloadPanelContent();
  }, [namesPayment]);
  useEffect(() => {
    if (!isRead) return;
    const timer = window.setTimeout(preloadPanelContent, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, [isRead]);

  const isFound = all.length > 0;
  const isShown = isReady && isRead && (isFound || !mayBeEmpty);
  if (isShown && !isFound && connections && awaitingFirstFetch(connections, undefined))
    return (
      <Message>
        <DataOnItsWay page='Upcoming' connections={connections.filter(isOnFirstFetch)} />
      </Message>
    );
  if (isShown && !isFound)
    return (
      <UpcomingFrame>
        <StateBlock
          icon={<Repeat />}
          title='No recurring payments found yet'
          detail='Payments to the same place on a regular rhythm show up here. Most patterns need at least three payments. A yearly payment of the same amount counts after two, unless both are everyday shopping, it goes to a person, or you pay that merchant often in between.'
        />
      </UpcomingFrame>
    );

  const baseCurrency = lists?.expenses.baseCurrency ?? null;
  const rows = {openKey: opened?.series.key ?? null, onOpen: openSeries};
  const isLost = opened === null && listsFailure !== undefined;
  const side = {ref: setHost, isOpen: opened !== null || view !== undefined};
  const panel = (
    <SeriesPanel
      shown={opened}
      view={view}
      allRecurring={
        view && (
          <AllRecurring
            view={view}
            month={search.month}
            lists={areListsAccepted ? lists : undefined}
            failure={listsFailure}
            today={today}
            onShow={change}
            rows={rows}
          />
        )
      }
      baseCurrency={baseCurrency}
      asOf={today}
      awaited={awaited}
      host={host}
      onClose={closePanel}
      onBack={address.backToAll}
      seriesOpener={address.seriesOpener}
      allOpener={address.allOpener}
      returnFocus={address.returnFocus}
      paymentId={(!isLost && search.payment) || null}
      onPayment={showPayment}
    />
  );
  if (failure)
    return (
      <>
        <UpcomingFrame panel={side}>
          <FailedLoad
            size='page'
            showsCode
            title="Couldn't load recurring payments"
            failure={failure}
          />
        </UpcomingFrame>
        {panel}
      </>
    );
  return (
    <SchedulePage
      schedule={isShown ? schedule : undefined}
      currency={baseCurrency}
      today={today}
      search={search}
      onShow={show}
      title={{onAll: pressAll, isAllOpen: view !== undefined, waits: !isShown}}
      awaited={awaited.of}
      rows={rows}
      side={side}
      panel={panel}
    />
  );
}
