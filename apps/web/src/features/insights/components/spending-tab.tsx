import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {LoadErrorState} from '@/components/shared/state-message';

import {usePeriodSpending} from '../api/use-period-spending';
import type {InsightsSearch} from '../types/insights-search';
import {type SpendingPeriod, formatDay} from '../utils/spending-period';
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

/** A period outside the owner's data has nothing to total or compare; it says which days the data covers instead. */
function noData(
  {firstDate, lastCoveredDay, through}: PeriodSpending,
  {label, end}: SpendingPeriod,
) {
  if (firstDate !== null && end < firstDate)
    return {
      title: `No data for ${label}`,
      detail: `Your data starts on ${formatDay(firstDate, 'd MMMM yyyy')}.`,
    };
  if (through !== null) return null;
  return {
    title: `No data for ${label} yet`,
    detail: lastCoveredDay
      ? `Your data runs to ${formatDay(lastCoveredDay, 'd MMMM yyyy')}.`
      : 'It shows here once your transactions arrive.',
  };
}
