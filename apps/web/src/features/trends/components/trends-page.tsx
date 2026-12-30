import {useNavigate, useRouter} from '@tanstack/react-router';
import {type Ref, useState} from 'react';

import {GroupTop} from '@/components/core/group-top';
import {PageColumns, PageFrame} from '@/components/core/page-columns';
import {LoneMessage, MessageAbove} from '@/components/shared/lone-message';
import {WAITING_TITLE} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {AccountsInForce, ChipPlace} from '@/features/banking/components/accounts-in-force';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {periodSearch, shownPeriod} from '@/features/banking/utils/shown-period';
import {MerchantLayer} from '@/features/merchants/components/merchant-layer';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {keptGrownList} from '@/hooks/use-grown-list';
import {useKeptRoom} from '@/hooks/use-kept-room';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {useFocusOpener} from '@/hooks/use-opener';
import {useIsNextLoading, useShownEntry} from '@/hooks/use-shown-entry';
import {cn} from '@/utils/cn';
import {holdScrollOf} from '@/utils/page-scroller';

import {useCategories} from '../api/report-reads';
import {useHistoryMonths} from '../api/use-history-months';
import {usePrefetchReport} from '../api/use-prefetch-report';
import {useTrendsState} from '../hooks/use-trends-state';
import type {TrendsSearch} from '../types/trends-search';
import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';
import {merchantRow} from '../utils/merchant-row';
import {PeriodReport} from './period-report';
import {PART} from './report-frame';
import {TrendsHeader, TrendsTitle} from './trends-header';
import {trendsMessage} from './trends-message';
import {TrendsOutline} from './trends-outline';

export function TrendsPage({search}: {search: TrendsSearch}) {
  const navigate = useNavigate({from: '/trends/'});
  const router = useRouter();
  const shown = useShownEntry();
  const isNextLoading = useIsNextLoading();
  const [merchantPlace, setMerchantPlace] = useState<HTMLElement | null>(null);
  const change = (next: Partial<TrendsSearch>, {replace = false} = {}) =>
    void navigate({
      replace,
      resetScroll: false,
      search: (previous) => ({...(isNextLoading() ? search : previous), ...next}),
      state: (previous) => keptGrownList(isNextLoading() ? shown : previous),
    });
  const closeMerchant = () => {
    if (!shown.merchantOpened) return change({merchant: undefined}, {replace: true});
    const now = router.latestLocation;
    const steps = shown.__TSR_index - 1 - now.state.__TSR_index;
    if (steps >= 0) return;
    const {day} = isNextLoading() ? search : (now.search as TrendsSearch);
    const stop = router.history.subscribe(() => {
      stop();
      const {latestLocation} = router;
      holdScrollOf(latestLocation);
      void navigate({
        replace: true,
        resetScroll: false,
        search: {...search, merchant: undefined, day},
        state: {...latestLocation.state, ...keptGrownList(shown)},
      });
    });
    router.history.go(steps);
  };
  return (
    <PageFrame className='mb-6 wide:mb-page-top'>
      <WaitingPage name='Trends'>
        <TrendsReport search={search} onChange={change} merchantRef={setMerchantPlace} />
      </WaitingPage>
      <MerchantLayer
        id={search.view ? undefined : search.merchant}
        panel={merchantPlace}
        openerOf={merchantRow}
        onClose={closeMerchant}
      />
    </PageFrame>
  );
}

function TrendsReport({
  search,
  onChange,
  merchantRef,
}: {
  search: TrendsSearch;
  onChange: (next: Partial<TrendsSearch>) => void;
  merchantRef: Ref<HTMLDivElement>;
}) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const calendar = {today, startDay};
  const period = shownPeriod(search, calendar);
  const {accounts} = search;
  const choice: ReportChoice = {accounts, period: period.query};
  const categories = useCategories(today, choice);
  const {history} = useHistoryMonths(today);
  const firstMonth = history?.months[0];
  const prefetch = usePrefetchReport(today);
  useFocusOpener();
  const [pinned, setPinned] = useState<HTMLElement | null>(null);
  const [columns, setColumns] = useState<HTMLElement | null>(null);
  const room = useKeptRoom(JSON.stringify([accounts, today, search.view]));

  const currency = useCurrencyAnswer();
  const state = useTrendsState(currency);
  const message = trendsMessage(state);
  const isOutline = Boolean(message);
  const hasFigures = !isOutline || state.is === 'recalculating';
  const report = {columns, room, calendar, period, choice, search, onChange, merchantRef};

  const header = (
    <TrendsHeader
      ref={setPinned}
      hasFigures={hasFigures}
      period={period}
      today={today}
      startDay={startDay}
      firstDate={categories.data?.firstDate ?? (firstMonth && `${firstMonth}-01`)}
      accounts={accounts}
      view={search.view ?? 'spending'}
      onPeriod={(next) => {
        room.keepPlace(columns);
        onChange({...periodSearch(next), day: undefined});
      }}
      onAccounts={(next) => onChange({accounts: next, day: undefined})}
      onView={(view) => onChange({view, merchant: undefined})}
      onAboutToOpen={(next) => prefetch.report({accounts, period: next.query}, search.by)}
    />
  );
  if (isMessageAlone(state))
    return (
      <>
        <TrendsTitle />
        <LoneMessage>{message}</LoneMessage>
      </>
    );
  return (
    <AccountsInForce
      part={PART}
      chosen={accounts}
      allFocus={hasFigures ? ACCOUNTS_BUTTON : WAITING_TITLE}
    >
      <PageColumns
        ref={setColumns}
        minHeight={room.minHeight}
        main={
          <>
            {header}
            <GroupTop below={pinned}>
              <div className='[&_:is(a,button,[role=slider])]:scroll-mt-(--group-top)'>
                <MessageAbove>{message}</MessageAbove>
                {isOutline ? (
                  <>
                    <ChipPlace />
                    <TrendsOutline {...report} />
                  </>
                ) : (
                  <div className={cn(!currency.isCurrencyKnown && 'only-bones')}>
                    <PeriodReport {...report} categories={categories} />
                  </div>
                )}
              </div>
            </GroupTop>
          </>
        }
      />
    </AccountsInForce>
  );
}
