import {getRouteApi} from '@tanstack/react-router';
import {useEffect} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {useWide} from '@/components/core/use-wide';
import {SettingsButton} from '@/components/shared/layout/settings-button';
import {LoneMessage} from '@/components/shared/lone-message';
import {WAITING_TITLE} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {useStartData} from '@/features/add-data/use-start-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {AccountsInForce} from '@/features/banking/components/accounts-in-force';
import {AllHiddenMessage} from '@/features/banking/components/all-hidden-message';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {arrivalOf, hasOnlyHiddenAccounts, isArriving} from '@/features/banking/utils/first-fetch';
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
import {ToDoButton} from '@/features/to-do/components/to-do-button';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useNow} from '@/hooks/use-now';
import {useOpenerLinks} from '@/hooks/use-opener';
import type {FirstHome} from '@/utils/first-home';
import {writeStorage} from '@/utils/storage';

import {useFirstHome} from '../hooks/use-first-home';
import {useHomePeriod} from '../hooks/use-home-period';
import {ALL_FOCUS} from '../utils/all-focus';
import {BalanceButton} from './balance-summary';
import {HomeOutline} from './home-outline';
import {HomeSections} from './home-sections';

const route = getRouteApi('/');

export function HomePage() {
  const now = useNow();
  const wide = useWide();
  const settings = useOpenerLinks('title')('settings', {to: '/settings'});
  const {bankConnections} = useGetAllBankConnections();
  const start = useHomeStart(now);
  const firstHome = useFirstHome();
  const banks = bankConnections?.filter(isConnectedBank);
  const isArrivingFirst = banks && banks.length > 0 && banks.every((one) => isArriving(one, now));
  const isAlone = isMessageAlone(start.state);
  const isTitleInRow = isAlone && !wide;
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
          <AddDataButton className='ml-auto' />
          {!wide && <ToDoButton />}
          <SettingsButton
            data-opener-part='title'
            data-report-opener={settings['data-report-opener']}
            onClick={settings.onClick}
            className='wide:hidden'
          />
        </>
      }
    >
      {isAlone ? wide && <PageTitle>Home</PageTitle> : <h1 className='sr-only'>Home</h1>}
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

function useHomeStart(now: number) {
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
  const hasHiddenAccount =
    connections?.some(({bankAccounts}) => bankAccounts.some(({isHidden}) => isHidden)) &&
    !hasOnlyHiddenAccounts(connections);
  const firstDate = data && !reporting.data?.recalculating ? data.firstDate !== null : undefined;
  const figures = firstDate ?? (readingFailure ? 'failed' : undefined);
  const state = usePageState({
    now,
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
      return <FirstFetchMessage page='home' connections={state.connections} now={state.now} />;
    case 'bankFailed':
      return (
        <FirstFetchFailedMessage page='home' connections={state.connections} now={state.now} />
      );
    case 'allHidden':
      return <AllHiddenMessage page='home' />;
    case 'unread':
    case 'recalculating':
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
  if (isMessageAlone(state)) return <LoneMessage>{whole}</LoneMessage>;
  const recalculating = state.is === 'recalculating';
  const messageOf = () => {
    if (recalculating) return <RecalculatingTotals currency={state.currency} />;
    if (state.is === 'unread' || !settings) return undefined;
    return asksForCurrency(settings) ? (
      <ReportingCurrencySetup />
    ) : (
      note && <CurrencyNote {...note} />
    );
  };
  return (
    <AccountsInForce
      part='spending'
      chosen={chosen.scope.accounts}
      allFocus={whole ? WAITING_TITLE : ALL_FOCUS}
    >
      {whole ? (
        <HomeOutline now={now} chosen={chosen} message={whole} />
      ) : (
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
          arrival={arrivalOf(start.connections)}
          search={search}
          chosen={chosen}
          mayBeEmpty={start.mayBeEmpty}
          firstHome={firstHome}
        />
      )}
    </AccountsInForce>
  );
}
