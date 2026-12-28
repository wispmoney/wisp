import {getRouteApi} from '@tanstack/react-router';
import {useEffect} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {useWide} from '@/components/core/use-wide';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {LoneMessage} from '@/components/shared/lone-message';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {useStartData} from '@/features/add-data/use-start-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {awaitsTransactions, isArriving} from '@/features/banking/utils/first-fetch';
import {type PageState, isMessageAlone} from '@/features/banking/utils/page-state';
import {
  asksForCurrency,
  reportingCurrencyKnown,
  useCurrencyAnswer,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {CurrencyNote} from '@/features/reporting-currency/components/currency-note';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useCurrencyNote} from '@/features/reporting-currency/hooks/use-currency-note';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useNow} from '@/hooks/use-now';
import {useOpenerLinks} from '@/hooks/use-opener';
import type {FirstHome} from '@/utils/first-home';
import {writeStorage} from '@/utils/storage';

import {useFirstHome} from '../hooks/use-first-home';
import {useHomePeriod} from '../hooks/use-home-period';
import {BalanceButton} from './balance-summary';
import {HomeOutline} from './home-outline';
import {HomeSections} from './home-sections';

const route = getRouteApi('/');

export function HomePage() {
  const now = useNow();
  const wide = useWide();
  const profile = useOpenerLinks('title')('settings', {to: '/settings'});
  const {bankConnections} = useGetAllBankConnections();
  const start = useHomeStart();
  const firstHome = useFirstHome();
  const banks = bankConnections?.filter(isConnectedBank);
  const isArrivingFirst = banks?.some(isArriving) && banks.every(isArriving);
  const isNothing = start.state.is === 'nothing';
  const isTitleInRow = isNothing && !wide;
  const canAdd = !isNothing && start.state.is !== 'unread';
  useForgetSectionLayout();
  return (
    <PageFrame
      className='mb-6'
      phoneRow={
        <>
          {isTitleInRow ? (
            <PageTitle>Home</PageTitle>
          ) : (
            <BalanceButton
              connections={banks}
              isAwaited={start.settings?.recalculating || isArrivingFirst}
              failure={wide || start.connections ? undefined : start.failure}
              now={now}
            />
          )}
          <span className='ml-auto'>{canAdd && <AddDataButton />}</span>
          <ProfileButton
            data-opener-part='title'
            data-report-opener={profile['data-report-opener']}
            onClick={profile.onClick}
            className='wide:hidden'
          />
        </>
      }
    >
      {isMessageAlone(start.state)
        ? !isTitleInRow && <PageTitle>Home</PageTitle>
        : !isTitleInRow && <h1 className='sr-only'>Home</h1>}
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
  const {mayBeEmpty, connections} = useStartData();
  const chosen = useHomePeriod(route.useSearch());
  const reading = useSpendingReading(chosen.calendar.today, {
    ...chosen.scope,
    accounts: undefined,
  });
  const {data} = reading;
  const readingFailure = useHeldFailure(reading);
  const {isCurrencyKnown} = useCurrencyAnswer();
  const hasHiddenAccount = connections?.some(({bankAccounts}) =>
    bankAccounts.some(({isHidden}) => isHidden),
  );
  const firstDate = data && !reporting.data?.recalculating ? data.firstDate !== null : undefined;
  const figures = firstDate ?? (readingFailure ? 'failed' : undefined);
  const state = usePageState({
    settings: reporting.data,
    isCurrencyKnown,
    hasData: hasHiddenAccount || figures,
  });
  const isFigureKnown = reportingCurrencyKnown(reporting) && state.is !== 'unread';
  const failure = useHeldFailure(
    {...connectionsRead, data: connections},
    {
      section: {missing: !connections || !isFigureKnown, reads: [reporting]},
    },
  );
  return {
    chosen,
    state,
    settings: reporting.data,
    connectionsRead,
    mayBeEmpty: mayBeEmpty || state.is === 'unread',
    connections,
    isCurrencyKnown,
    isFigureKnown,
    failure,
  };
}

type Start = ReturnType<typeof useHomeStart>;

function wholeMessage(state: PageState) {
  switch (state.is) {
    case 'nothing':
      return <AddFirstData page='home' />;
    case 'asking':
      return <ReportingCurrencySetup />;
    case 'firstFetch':
      return <FirstFetchMessage connections={state.connections} />;
    case 'unread':
    case 'recalculating':
    case 'bankFailed':
    case 'failed':
    case 'offline':
    case 'data':
      return undefined;
  }
}

function HomeBody({start, firstHome}: {start: Start; firstHome: FirstHome | null}) {
  const now = useNow();
  const search = route.useSearch();
  const note = useCurrencyNote();
  const {chosen, state, settings, isCurrencyKnown, isFigureKnown} = start;
  const whole = wholeMessage(state);
  if (whole)
    return isMessageAlone(state) ? (
      <LoneMessage>{whole}</LoneMessage>
    ) : (
      <HomeOutline now={now} chosen={chosen} message={whole} />
    );
  const recalculating = state.is === 'recalculating';
  const messageOf = () => {
    if (state.is === 'bankFailed')
      return <FirstFetchFailedMessage page='home' connections={state.connections} />;
    if (recalculating) return <RecalculatingTotals currency={state.currency} />;
    if (state.is === 'unread' || !settings) return undefined;
    return asksForCurrency(settings) ? (
      <ReportingCurrencySetup />
    ) : (
      note && <CurrencyNote {...note} />
    );
  };
  return (
    <HomeSections
      connections={start.connections}
      connectionsRead={start.connectionsRead}
      failure={start.failure}
      known={isFigureKnown}
      waitsForMessage={
        !isCurrencyKnown || (state.is === 'unread' && start.connections !== undefined)
      }
      recalculating={recalculating}
      message={messageOf()}
      isAwaited={awaitsTransactions(start.connections)}
      search={search}
      chosen={chosen}
      mayBeEmpty={start.mayBeEmpty}
      firstHome={firstHome}
    />
  );
}
