import {useNavigate, useRouter} from '@tanstack/react-router';
import {type Ref, useState} from 'react';

import {GroupTop} from '@/components/core/group-top';
import {PageColumns, PageFrame} from '@/components/core/page-columns';
import {TooltipProvider} from '@/components/ui/tooltip';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {periodSearch} from '@/features/banking/utils/shown-period';
import {MerchantLayer} from '@/features/merchants/components/merchant-layer';
import {keptGrownList} from '@/hooks/use-grown-list';
import {useKeptRoom} from '@/hooks/use-kept-room';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {useFocusOpener} from '@/hooks/use-opener';
import {useIsNextLoading, useShownEntry} from '@/hooks/use-shown-entry';
import {holdScrollOf} from '@/utils/page-scroller';

import {useCategories} from '../api/report-reads';
import {useHistoryMonths} from '../api/use-history-months';
import {usePrefetchReport} from '../api/use-prefetch-report';
import type {TrendsSearch} from '../types/trends-search';
import {periodOnTab, tabSearch} from '../utils/trends-links';
import {CashFlowReport} from './cash-flow-report';
import {SpendingReport} from './spending-report';
import {TrendsGate} from './trends-gate';
import {TrendsHeader, TrendsTitle} from './trends-header';

const merchantRow = (id: string) =>
  document.querySelector<HTMLElement>(
    `[data-opener-part='breakdown'] [data-report-opener='${CSS.escape(id)}']`,
  );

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
      <TrendsGate title={<TrendsTitle />}>
        <TrendsReport search={search} onChange={change} merchantRef={setMerchantPlace} />
      </TrendsGate>
      <MerchantLayer
        id={search.tab === 'cash' ? undefined : search.merchant}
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
  const ownStartDay = useMonthStartDay();
  const {period, startDay} = periodOnTab(search, {today, startDay: ownStartDay});
  const {accounts} = search;
  const choice: ReportChoice = {accounts, period: period.query};
  const isCash = search.tab === 'cash';
  const categories = useCategories(today, choice, !isCash);
  const {history} = useHistoryMonths(today);
  const firstMonth = history?.months[0];
  const prefetch = usePrefetchReport(today);
  useFocusOpener();
  const [pinned, setPinned] = useState<HTMLElement | null>(null);
  const [columns, setColumns] = useState<HTMLElement | null>(null);
  const room = useKeptRoom(JSON.stringify([choice, today, isCash]));

  const header = (
    <TrendsHeader
      ref={setPinned}
      period={period}
      today={today}
      startDay={startDay}
      firstDate={categories.data?.firstDate ?? (firstMonth && `${firstMonth}-01`)}
      accounts={accounts}
      tab={search.tab}
      onPeriod={(next) => onChange({...periodSearch(next), day: undefined})}
      onAccounts={(next) => onChange({accounts: next, day: undefined})}
      onTab={(next) => onChange({...tabSearch(next, period, ownStartDay), day: undefined})}
      onAboutToOpen={(next) => {
        if (!isCash) prefetch.report({accounts, period: next.query}, search.by);
      }}
    />
  );
  return (
    <PageColumns
      ref={setColumns}
      minHeight={room.minHeight}
      className={isCash ? 'wide:grid-cols-1' : undefined}
      main={
        <>
          {header}
          <GroupTop below={pinned}>
            <div className='[&_:is(a,button,[role=slider])]:scroll-mt-(--group-top)'>
              {isCash ? (
                // Radix: tooltips under one TooltipProvider skip the delay when moving from one to the next.
                <TooltipProvider delayDuration={300}>
                  <CashFlowReport
                    period={period}
                    today={today}
                    accounts={accounts}
                    compare={search.compare}
                    onChange={onChange}
                  />
                </TooltipProvider>
              ) : (
                <SpendingReport
                  {...{columns, room, today, startDay, period, choice, search, categories}}
                  {...{onChange, merchantRef}}
                />
              )}
            </div>
          </GroupTop>
        </>
      }
    />
  );
}
