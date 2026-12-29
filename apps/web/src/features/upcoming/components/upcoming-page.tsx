import {useQuery} from '@tanstack/react-query';
import {Repeat} from 'lucide-react';
import {type ReactNode, useCallback, useEffect, useMemo, useState} from 'react';

import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {StateBlock} from '@/components/core/state-block';
import {LoneMessage} from '@/components/shared/lone-message';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {OpenAccounts} from '@/features/banking/components/open-accounts';
import {ALL_HIDDEN} from '@/features/banking/utils/empty-period';
import {hasOnlyHiddenAccounts} from '@/features/banking/utils/first-fetch';
import {allSeries} from '@/features/banking/utils/hidden-series';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {
  moneyFiguresReady,
  useCurrencyAnswer,
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';

import {useOpenSeries} from '../hooks/use-open-series';
import {preloadPanelContent} from '../hooks/use-panel-content';
import {useUpcomingAddress} from '../hooks/use-upcoming-address';
import type {RecurringSearch} from '../types/recurring-search';
import {withOwnAmounts} from '../utils/own-amounts';
import {itemsOn, scheduleOf} from '../utils/schedule';
import {AllRecurring} from './all-recurring';
import {SchedulePage} from './schedule-page';
import {SeriesPanel} from './series-panel';
import {UpcomingFrame} from './upcoming-frame';

const AFTER_FIRST_VIEW_MS = 1000;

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

function MessageAlone({children}: {children: ReactNode}) {
  return (
    <UpcomingFrame>
      <LoneMessage>{children}</LoneMessage>
    </UpcomingFrame>
  );
}

function Gate(props: PageProps) {
  const reporting = useReportingCurrency();
  const currency = useCurrencyAnswer();
  const state = usePageState({...currency, hasData: undefined});
  if (state.is === 'nothing')
    return (
      <MessageAlone>
        <AddFirstData page='upcoming' />
      </MessageAlone>
    );
  if (state.is === 'asking')
    return (
      <MessageAlone>
        <ReportingCurrencySetup />
      </MessageAlone>
    );
  const recalculating = state.is === 'recalculating';
  return (
    <Recurring
      isReady={recalculating || moneyFiguresReady(reporting)}
      recalculating={recalculating}
      currency={currency}
      {...props}
    />
  );
}

function Recurring({
  isReady,
  recalculating,
  currency,
  search,
  address,
}: PageProps & {
  isReady: boolean;
  recalculating: boolean;
  currency: ReturnType<typeof useCurrencyAnswer>;
}) {
  const {change, openSeries, showPayment, closePanel, pressAll, show} = address;
  const {view} = search;
  const today = useLocalDate();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const read = useGetRecurringSeries(today, {enabled: isReady});
  const {data: lists} = read;
  const isSettled = lists !== undefined && read.isFetchedAfterMount && read.fetchStatus === 'idle';
  const coverage = useQuery(dataCoverageQueryOptions(today));
  const awaited = useAwaitedBanks({today, coverage, scope: lists?.scope});
  const failure = useHeldFailure(read);

  const all = useMemo(() => (lists ? allSeries(lists) : []), [lists]);
  const onMoved = useCallback(
    (key: string | undefined) =>
      change(key ? {series: key} : {series: undefined, payment: undefined}),
    [change],
  );
  const opened = useOpenSeries({
    all,
    settled: isSettled,
    asked: search.series,
    holdsPayment: search.payment !== undefined,
    onMoved,
  });

  const accepted = useFiguresCurrencyAccepted();
  const areListsAccepted =
    lists !== undefined &&
    (all.length === 0 ||
      [lists.expenses, lists.income].every(({baseCurrency}) => accepted(baseCurrency)));
  const shownLists = useMemo(() => {
    if (lists && recalculating) return withOwnAmounts(lists);
    return areListsAccepted ? lists : undefined;
  }, [lists, recalculating, areListsAccepted]);
  const schedule = useMemo(() => shownLists && scheduleOf(shownLists, today), [shownLists, today]);

  const isDayGone =
    schedule !== undefined &&
    search.day !== undefined &&
    itemsOn(schedule, search.day).length === 0;
  const dropsDay = isSettled && isDayGone;
  useEffect(() => {
    if (dropsDay) change({day: undefined});
  }, [dropsDay, change]);
  const isRead = schedule !== undefined;
  const namesPayment = search.series !== undefined;
  useEffect(() => {
    if (namesPayment) preloadPanelContent();
  }, [namesPayment]);
  useEffect(() => {
    if (!isRead) return;
    const timer = window.setTimeout(preloadPanelContent, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, [isRead]);

  const {bankConnections = []} = useGetAllBankConnections();
  const isFound = all.length > 0;
  const state = usePageState({...currency, hasData: isRead ? isFound : undefined});
  const isShown = isReady && isRead && state.is !== 'unread';
  const isAwaited = isShown && state.is === 'firstFetch';
  usePageContent(isShown && state.is === 'data');
  if (state.is === 'failed' || state.is === 'offline')
    return (
      <UpcomingFrame>
        <FailedLoad
          size='page'
          title="Couldn't load your bills and income"
          failure={state.failure}
        />
      </UpcomingFrame>
    );
  if (state.is === 'bankFailed')
    return (
      <MessageAlone>
        <FirstFetchFailedMessage page='upcoming' connections={state.connections} />
      </MessageAlone>
    );
  if (!opened && isMessageAlone(state) && state.is === 'firstFetch')
    return (
      <MessageAlone>
        <FirstFetchMessage page='upcoming' connections={state.connections} />
      </MessageAlone>
    );
  const isEmpty = isShown && !isFound && !isAwaited && !recalculating && !opened;
  if (isEmpty && hasOnlyHiddenAccounts(bankConnections))
    return (
      <MessageAlone>
        <EmptyText size='page' {...ALL_HIDDEN} step={<OpenAccounts />} />
      </MessageAlone>
    );
  if (isEmpty)
    return (
      <UpcomingFrame>
        <StateBlock
          icon={<Repeat />}
          title='No recurring payments found yet'
          detail='Payments to the same place on a regular rhythm show up here. Most patterns need at least three payments. A yearly payment of the same amount counts after two, unless both are everyday shopping, it goes to a person, or you pay that merchant often in between.'
        />
      </UpcomingFrame>
    );

  const message = () => {
    if (state.is === 'firstFetch')
      return <FirstFetchMessage page='upcoming' connections={state.connections} />;
    return recalculating ? (
      <RecalculatingTotals currency={currency.settings?.currency ?? null} />
    ) : undefined;
  };
  const baseCurrency = lists?.expenses.baseCurrency ?? null;
  const rows = {openKey: opened?.series.key ?? null, onOpen: openSeries};
  const isSeriesUnread = opened === null && failure !== undefined;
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
            lists={areListsAccepted && !recalculating ? lists : undefined}
            failure={failure}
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
      paymentId={(!isSeriesUnread && search.payment) || null}
      onPayment={showPayment}
    />
  );
  if (failure)
    return (
      <>
        <UpcomingFrame panel={side}>
          <FailedLoad size='page' title="Couldn't load your bills and income" failure={failure} />
        </UpcomingFrame>
        {panel}
      </>
    );
  return (
    <SchedulePage
      isOutline={isAwaited}
      waitsForMessage={!currency.isCurrencyKnown}
      message={message()}
      recalculating={recalculating}
      schedule={isShown && !isAwaited ? schedule : undefined}
      currency={shownLists?.expenses.baseCurrency ?? null}
      today={today}
      search={search}
      onShow={show}
      title={{onAll: pressAll, isAllOpen: view !== undefined, waits: !isShown || isAwaited}}
      awaited={awaited.of}
      rows={rows}
      side={side}
      panel={panel}
    />
  );
}
