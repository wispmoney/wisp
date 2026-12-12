import type {SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {LoadErrorState} from '@/components/shared/state-message';
import type {Overview} from '@/features/dashboard/utils/overview';

import {usePeriodSpending} from '../api/use-period-spending';
import type {InsightsSubPageSearch} from '../types/insights-search';
import {noData} from '../utils/no-data';
import type {SpendingPeriod} from '../utils/spending-period';
import {CategorySpending, CategorySpendingLoading} from './category-spending';
import {SpendingFigure} from './spending-figure';
import {TagTotalsCard} from './tag-totals-card';

export function SpendingTab({
  period,
  comparison,
  search,
  today,
  overview,
}: {
  period: SpendingPeriod;
  comparison: SpendingComparison;
  search: InsightsSubPageSearch;
  today: string;
  overview: Overview | null;
}) {
  const {spending, isError, error, refetch} = usePeriodSpending(
    period.interval,
    period.start,
    today,
  );
  if (isError)
    return <LoadErrorState title="Couldn't load your spending" error={error} onRetry={refetch} />;
  const missing = spending && noData(spending, period);
  if (missing) return <BandMessage title={missing.title}>{missing.detail}</BandMessage>;
  return (
    <>
      <SpendingFigure period={period} spending={spending} comparison={comparison} />
      {spending ? (
        <CategorySpending spending={spending} comparison={comparison} search={search} />
      ) : (
        <CategorySpendingLoading />
      )}
      <TagTotalsCard
        today={today}
        from={period.start.slice(0, 7)}
        to={(period.end < today ? period.end : today).slice(0, 7)}
        months={overview?.months ?? null}
      />
    </>
  );
}
