import type {SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {usePageContent} from '@/components/shared/page-status';
import {LoadErrorState} from '@/components/shared/state-message';

import {usePeriodSpending} from '../api/use-period-spending';
import type {InsightsSearch} from '../types/trends-search';
import {noData} from '../utils/no-data';
import type {SpendingPeriod} from '../utils/spending-period';
import {GroupedSpending} from './grouped-spending';
import {OneOffPurchases} from './one-off-purchases';
import {PeriodTransactionsLink} from './period-transactions-link';
import {RecurringChanges} from './recurring-changes';
import {SpendingFigure} from './spending-figure';

export function SpendingTab({
  period,
  comparison,
  onCompare,
  search,
  today,
  onChange,
}: {
  period: SpendingPeriod;
  comparison: SpendingComparison;
  onCompare: (comparison: SpendingComparison) => void;
  search: InsightsSearch;
  today: string;
  onChange: (next: Partial<InsightsSearch>) => void;
}) {
  const {spending, isError, error, refetch} = usePeriodSpending(
    period.interval,
    period.start,
    today,
  );
  usePageContent(spending !== undefined);
  const missing = spending && noData(spending, period);
  if (missing) return <BandMessage title={missing.title}>{missing.detail}</BandMessage>;
  return (
    <>
      {isError ? (
        <LoadErrorState title="Couldn't load your spending" error={error} onRetry={refetch} />
      ) : (
        <SpendingFigure {...{period, spending, comparison, onCompare}} />
      )}
      <GroupedSpending
        failed={isError}
        {...{spending, period, comparison, today, search, onChange}}
      />
      <OneOffPurchases period={period} today={today} />
      {period.interval === 'month' && <RecurringChanges month={period.at} today={today} />}
      <PeriodTransactionsLink period={period} />
    </>
  );
}
