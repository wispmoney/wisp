import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PageHeader} from '@/components/shared/layout/page-header';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useOverview} from '@/features/dashboard/api/use-overview';
import {useLocalDate} from '@/hooks/use-local-date';

import type {InsightsSearch} from '../types/insights-search';
import {insightsPeriod, spendingComparison, spendingPeriod} from '../utils/spending-period';
import {CashFlowTab} from './cash-flow-tab';
import {InsightsGate} from './insights-gate';
import {MerchantDetails} from './merchant-details';
import {ComparisonSelect, IntervalToggle, PeriodStepper} from './period-controls';
import {SpendingTab} from './spending-tab';

type PageProps = {
  search: InsightsSearch;
  /** Adds to the history, so Back returns to the tab, period and comparison before. */
  onChange: (next: Partial<InsightsSearch>) => void;
  onMerchantClose: () => void;
};

export function InsightsPage({search, onChange, onMerchantClose}: PageProps) {
  return (
    <>
      {/* One provider for the page, so moving between figures shows the next tip without a new delay. */}
      <TooltipProvider delayDuration={300}>
        <AppBodyLayout>
          <InsightsGate
            title={
              <PageHeader>
                <h1 className='text-page-title'>Insights</h1>
              </PageHeader>
            }
          >
            <InsightsReport search={search} onChange={onChange} />
          </InsightsGate>
        </AppBodyLayout>
      </TooltipProvider>
      <MerchantDetails id={search.merchant} onClose={onMerchantClose} />
    </>
  );
}

function InsightsReport({search, onChange}: Pick<PageProps, 'search' | 'onChange'>) {
  const today = useLocalDate();
  const {overview} = useOverview(today);
  const period = spendingPeriod(search.period, today);
  const comparison = spendingComparison(search.compare, period);
  const setPeriod = (at: string) => onChange({period: insightsPeriod(at, today)});
  const cash = search.tab === 'cash';
  return (
    <>
      <PageHeader pinned wrap>
        <h1 className='min-w-0 truncate text-page-title'>Insights</h1>
        <ToggleGroup
          type='single'
          variant='segment'
          size='segment'
          value={cash ? 'cash' : 'spending'}
          onValueChange={(next) => {
            if (next) onChange({tab: next === 'cash' ? 'cash' : undefined});
          }}
          aria-label='Show'
          className='ml-auto shrink-0'
        >
          <ToggleGroupItem value='spending'>Spending</ToggleGroupItem>
          <ToggleGroupItem value='cash'>Cash flow</ToggleGroupItem>
        </ToggleGroup>
      </PageHeader>
      <div className='mt-4 grid grid-cols-1 gap-6'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
          <PeriodStepper
            period={period}
            firstMonth={overview?.months[0]?.month}
            onChange={setPeriod}
          />
          <IntervalToggle period={period} today={today} onChange={setPeriod} />
          <ComparisonSelect
            interval={period.interval}
            value={comparison}
            onChange={(next) => onChange({compare: next === 'usual' ? undefined : next})}
          />
        </div>
        {cash ? (
          <CashFlowTab
            period={period}
            comparison={comparison}
            compare={search.compare}
            today={today}
          />
        ) : (
          <SpendingTab
            key={period.at}
            period={period}
            comparison={comparison}
            search={{
              period: period.interval === 'year' ? Number(period.at) : period.at,
              compare: search.compare,
            }}
            today={today}
            overview={overview}
          />
        )}
      </div>
    </>
  );
}
