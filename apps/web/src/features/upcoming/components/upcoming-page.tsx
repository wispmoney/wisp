import {Repeat} from 'lucide-react';
import {type ReactNode, useEffect, useMemo} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {StateBlock} from '@/components/core/state-block';
import {useWide} from '@/components/core/use-wide';
import {LoneMessage} from '@/components/shared/lone-message';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {AllHiddenMessage} from '@/features/banking/components/all-hidden-message';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useNow} from '@/hooks/use-now';

import {preloadPanelContent} from '../hooks/use-panel-content';
import {useRecurringLists} from '../hooks/use-recurring-lists';
import {useUpcomingAddress} from '../hooks/use-upcoming-address';
import type {RecurringSearch} from '../types/recurring-search';
import {withOwnAmounts} from '../utils/own-amounts';
import {itemsOn, scheduleOf} from '../utils/schedule';
import {SchedulePage} from './schedule-page';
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

function useClosesAll({search: {view}, address: {change}}: PageProps, isOnlyMessage: boolean) {
  const closes = view !== undefined && isOnlyMessage;
  useEffect(() => {
    if (closes) change({view: undefined, month: undefined});
  }, [closes, change]);
}

function Gate(props: PageProps) {
  const currency = useCurrencyAnswer();
  const now = useNow();
  const state = usePageState({...currency, now, hasData: undefined});
  useClosesAll(props, state.is === 'nothing' || state.is === 'asking');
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
  return <Recurring {...props} />;
}

function Recurring(props: PageProps) {
  const {search, address} = props;
  const {change, openSeries, pressAll, show} = address;
  const {view} = search;
  const wide = useWide();
  const recurring = useRecurringLists();
  const {today, currency, recalculating, isReady, lists, all, isSettled, awaited, failure} =
    recurring;
  const shownLists = useMemo(
    () => (lists && recalculating ? withOwnAmounts(lists) : recurring.accepted),
    [lists, recalculating, recurring.accepted],
  );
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
  useEffect(() => {
    if (!isRead) return;
    const timer = window.setTimeout(preloadPanelContent, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, [isRead]);

  const isFound = all.length > 0;
  const now = useNow();
  const state = usePageState({...currency, now, hasData: isRead ? isFound : undefined});
  const isShown = isReady && isRead && state.is !== 'unread';
  const isAwaited = isShown && state.is === 'firstFetch';
  usePageContent(isShown && state.is === 'data');
  const isPaymentNamed = search.series !== undefined;
  const isEmpty = isShown && !isFound && !isAwaited && !recalculating && !isPaymentNamed;
  const isOnlyMessage = isMessageAlone(state) && !isPaymentNamed;
  useClosesAll(props, isOnlyMessage || (isEmpty && isSettled));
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
  if (state.is === 'allHidden' && isOnlyMessage)
    return (
      <MessageAlone>
        <AllHiddenMessage page='upcoming' />
      </MessageAlone>
    );
  if (state.is === 'bankFailed')
    return (
      <MessageAlone>
        <FirstFetchFailedMessage page='upcoming' connections={state.connections} now={state.now} />
      </MessageAlone>
    );
  if (state.is === 'firstFetch' && isOnlyMessage)
    return (
      <MessageAlone>
        <FirstFetchMessage page='upcoming' connections={state.connections} now={state.now} />
      </MessageAlone>
    );
  if (isEmpty)
    return (
      <UpcomingFrame>
        <StateBlock
          icon={<Repeat />}
          title='No bills or recurring income yet'
          detail='They show up here once Wisp has seen them repeat, usually after three times.'
        />
      </UpcomingFrame>
    );

  const message = () => {
    if (state.is === 'firstFetch')
      return <FirstFetchMessage page='upcoming' connections={state.connections} now={state.now} />;
    return recalculating ? (
      <RecalculatingTotals currency={currency.settings?.currency ?? null} />
    ) : undefined;
  };
  const rows = {openKey: search.series ?? null, onOpen: openSeries};
  const isSaidByPage = wide && failure !== undefined;
  const side = {
    ref: address.setPanel,
    isOpen: !isSaidByPage && (isPaymentNamed || view !== undefined),
  };
  return (
    <SchedulePage
      failure={failure}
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
    />
  );
}
