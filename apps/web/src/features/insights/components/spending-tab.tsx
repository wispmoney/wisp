import type {SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {LoadErrorState} from '@/components/shared/state-message';

import {usePeriodSpending} from '../api/use-period-spending';
import type {InsightsSearch} from '../types/insights-search';
import {noData} from '../utils/no-data';
import type {SpendingPeriod} from '../utils/spending-period';
import {GroupedSpending} from './grouped-spending';
import {SpendingFigure} from './spending-figure';

export function SpendingTab({
  period,
  comparison,
  search,
  today,
  onChange,
}: {
  period: SpendingPeriod;
  comparison: SpendingComparison;
  search: InsightsSearch;
  today: string;
  onChange: (next: Partial<InsightsSearch>) => void;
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
      <GroupedSpending {...{spending, period, comparison, today, search, onChange}} />
    </>
  );
}
