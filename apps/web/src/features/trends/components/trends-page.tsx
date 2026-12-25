import {useNavigate, useRouter} from '@tanstack/react-router';

import {PageFrame} from '@/components/core/page-columns';
import {TooltipProvider} from '@/components/ui/tooltip';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {useFocusOpener} from '@/hooks/use-opener';

import {useCategories} from '../api/report-reads';
import {useHistoryMonths} from '../api/use-history-months';
import {usePrefetchReport} from '../api/use-prefetch-report';
import {keptFullList} from '../hooks/use-show-all';
import type {TrendsSearch} from '../types/trends-search';
import {periodSearch, trendsPeriod} from '../utils/shown-period';
import {tabSearch} from '../utils/trends-links';
import {CashFlowReport} from './cash-flow-report';
import {MerchantSheet} from './merchant-details';
import {SpendingReport} from './spending-report';
import {TrendsGate} from './trends-gate';
import {TrendsHeader, TrendsTitle} from './trends-header';

export function TrendsPage({search}: {search: TrendsSearch}) {
  const navigate = useNavigate({from: '/trends/'});
  const router = useRouter();
  const closeMerchant = () => {
    if (router.history.location.state.merchantOpened) return router.history.back();
    void navigate({
      replace: true,
      resetScroll: false,
      search: (previous) => ({...previous, merchant: undefined}),
      state: keptFullList,
    });
  };
  return (
    <PageFrame className='mb-6'>
      <TrendsGate title={<TrendsTitle />}>
        <TrendsReport
          search={search}
          onChange={(next) =>
            void navigate({
              resetScroll: false,
              search: (previous) => ({...previous, ...next}),
              state: keptFullList,
            })
          }
          onMerchantClose={closeMerchant}
        />
      </TrendsGate>
      <MerchantSheet
        id={search.tab === 'cash' ? undefined : search.merchant}
        onClose={closeMerchant}
      />
    </PageFrame>
  );
}

function TrendsReport({
  search,
  onChange,
  onMerchantClose,
}: {
  search: TrendsSearch;
  onChange: (next: Partial<TrendsSearch>) => void;
  onMerchantClose: () => void;
}) {
  const today = useLocalDate();
  const ownStartDay = useMonthStartDay();
  const {period, startDay} = trendsPeriod(search, {today, startDay: ownStartDay});
  const {accounts} = search;
  const choice: ReportChoice = {accounts, period: period.query};
  const isCash = search.tab === 'cash';
  const categories = useCategories(today, choice, !isCash);
  const {history} = useHistoryMonths(today);
  const firstMonth = history?.months[0];
  const prefetch = usePrefetchReport(today);
  useFocusOpener(search, ({interval, period, to, accounts, merchant, tab}) => [
    interval,
    period,
    to,
    accounts,
    merchant,
    tab,
  ]);

  const header = (
    <TrendsHeader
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
  if (isCash)
    return (
      // Radix: tooltips under one TooltipProvider skip the delay when moving from one to the next.
      <TooltipProvider delayDuration={300}>
        {header}
        <CashFlowReport
          period={period}
          today={today}
          accounts={accounts}
          compare={search.compare}
          onChange={onChange}
        />
      </TooltipProvider>
    );
  return (
    <SpendingReport
      {...{header, today, startDay, period, choice, search, categories, onChange, onMerchantClose}}
    />
  );
}
