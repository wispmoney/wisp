import type {SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';

import {useCashFlowHistory} from '../api/use-cash-flow-history';
import type {InsightsSearch} from '../types/insights-search';
import {hasData, lastCompletePeriod, lastMonthOf} from '../utils/cash-flow-months';
import type {SpendingPeriod} from '../utils/spending-period';
import {BalanceFigure} from './balance-figure';
import {CashFlowHeadline} from './cash-flow-headline';
import {LeftOverMonths} from './left-over-months';
import {MoneyFlowSection} from './money-flow-section';

export function CashFlowTab({
  period,
  comparison,
  compare,
  onCompare,
  today,
}: {
  period: SpendingPeriod;
  comparison: SpendingComparison;
  onCompare: (comparison: SpendingComparison) => void;
  /** The comparison as the address keeps it, for the links that keep it too. */
  compare: InsightsSearch['compare'];
  today: string;
}) {
  const cashFlow = useCashFlowHistory(today);
  const {history} = cashFlow;
  if (history?.size === 0)
    return (
      <BandMessage title='No history yet'>
        Your cash flow appears here once the first transactions arrive.
      </BandMessage>
    );
  const last = lastMonthOf(period, today);
  const drawn = history && lastCompletePeriod(history, period, today);
  return (
    <>
      <div className='@container'>
        <div className='grid grid-cols-1 items-start gap-x-10 gap-y-4 @min-[38rem]:grid-cols-[minmax(0,1fr)_auto]'>
          <CashFlowHeadline
            period={period}
            comparison={comparison}
            onCompare={onCompare}
            cashFlow={cashFlow}
            today={today}
          />
          <BalanceFigure month={last} today={today} />
        </div>
      </div>
      <LeftOverMonths
        cashFlow={cashFlow}
        period={period}
        last={last}
        compare={compare}
        today={today}
      />
      <MoneyFlowSection
        period={period}
        drawn={drawn}
        failure={cashFlow.isError ? {error: cashFlow.error, retry: cashFlow.refetch} : undefined}
        covered={!history || hasData(history, period)}
        compare={compare}
        today={today}
      />
    </>
  );
}
