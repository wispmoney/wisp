import type {SpendingComparison} from '@wisp/contracts';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PageHeader} from '@/components/shared/layout/page-header';
import {WaitingPage} from '@/components/shared/waiting-message';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useLocalDate} from '@/hooks/use-local-date';

import {useHistoryMonths} from '../api/use-history-months';
import {usePrefetchSpending} from '../api/use-prefetch-spending';
import type {InsightsSearch} from '../types/trends-search';
import {insightsPeriod, spendingComparison, spendingPeriod} from '../utils/spending-period';
import {CashFlowTab} from './cash-flow-tab';
import {MerchantDetails} from './merchant-details';
import {PeriodStepper} from './period-controls';
import {SpendingTab} from './spending-tab';
import {InsightsGate} from './trends-gate';

type PageProps = {
  search: InsightsSearch;
  onChange: (next: Partial<InsightsSearch>) => void;
  onMerchantClose: () => void;
};

export function InsightsPage({search, onChange, onMerchantClose}: PageProps) {
  return (
    <>
      {/* Radix: tooltips under one TooltipProvider skip the delay when moving from one to the next. */}
      <TooltipProvider delayDuration={300}>
        <AppBodyLayout>
          <WaitingPage name='Trends'>
            <InsightsGate
              title={
                <PageHeader>
                  <h1 className='text-page-title'>Trends</h1>
                </PageHeader>
              }
            >
              <InsightsReport search={search} onChange={onChange} />
            </InsightsGate>
          </WaitingPage>
        </AppBodyLayout>
      </TooltipProvider>
      <MerchantDetails id={search.merchant} onClose={onMerchantClose} />
    </>
  );
}

function InsightsReport({search, onChange}: Pick<PageProps, 'search' | 'onChange'>) {
  const today = useLocalDate();
  const {history} = useHistoryMonths(today);
  const period = spendingPeriod(search.period, today);
  const comparison = spendingComparison(search.compare, period);
  const prefetch = usePrefetchSpending(today);
  const setPeriod = (at: string) => onChange({period: insightsPeriod(at)});
  const cash = search.tab === 'cash';
  const setComparison = (next: SpendingComparison) =>
    onChange({compare: next === 'usual' ? undefined : next});
  return (
    <>
      <PageHeader pinned wrap>
        <h1 className='min-w-0 truncate text-page-title'>Trends</h1>
        <div className='@container max-sm:-mr-3 max-sm:min-w-0 max-sm:grow max-sm:basis-44 sm:ml-2 sm:w-72'>
          <PeriodStepper
            period={period}
            firstMonth={history?.months[0]}
            today={today}
            onChange={setPeriod}
            onAboutToChange={(at) => {
              if (!cash) prefetch.period(spendingPeriod(insightsPeriod(at), today), search.by);
            }}
          />
        </div>
        <ToggleGroup
          type='single'
          variant='segment'
          size='segment'
          value={cash ? 'cash' : 'spending'}
          onValueChange={(next) => {
            if (next) onChange({tab: next === 'cash' ? 'cash' : undefined});
          }}
          aria-label='Show'
          className='shrink-0 max-sm:grid max-sm:w-full max-sm:grid-cols-2 sm:ml-auto'
        >
          <ToggleGroupItem value='spending'>Spending</ToggleGroupItem>
          <ToggleGroupItem value='cash'>Cash flow</ToggleGroupItem>
        </ToggleGroup>
      </PageHeader>
      <div className='mt-4 grid grid-cols-1 gap-6'>
        {cash ? (
          <CashFlowTab
            period={period}
            comparison={comparison}
            compare={search.compare}
            onCompare={setComparison}
            today={today}
          />
        ) : (
          <SpendingTab
            key={period.at}
            period={period}
            comparison={comparison}
            onCompare={setComparison}
            search={search}
            today={today}
            onChange={onChange}
          />
        )}
      </div>
    </>
  );
}
