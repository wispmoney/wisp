import type {SpendingComparison} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {LoadErrorState} from '@/components/shared/state-message';
import {signed} from '@/features/dashboard/utils/format';
import {historyFrom} from '@/features/dashboard/utils/history';

import type {useCashFlowHistory} from '../api/use-cash-flow-history';
import {usePeriodSpending} from '../api/use-period-spending';
import {comparedLeftOver, hasData, leftOverIn} from '../utils/cash-flow-months';
import {noData} from '../utils/no-data';
import {notableChange} from '../utils/spending-changes';
import {type SpendingPeriod, countedDay} from '../utils/spending-period';
import {ComparisonMenu} from './period-controls';
import {FigureComparison, PeriodFigure} from './period-figure';
import {SpendingFigure} from './spending-figure';

/** What was left over in an ended period. While one runs, what it spent so far, as income often lands late in it. */
export function CashFlowHeadline({
  period,
  comparison,
  onCompare,
  cashFlow: {history, currency, ...cashFlow},
  today,
}: {
  period: SpendingPeriod;
  comparison: SpendingComparison;
  onCompare: (comparison: SpendingComparison) => void;
  cashFlow: ReturnType<typeof useCashFlowHistory>;
  today: string;
}) {
  const {spending, ...read} = usePeriodSpending(period.interval, period.start, today);
  // A cash flow that failed says so over the months below.
  if (!period.running && cashFlow.isError) return <span />;
  if (read.isError)
    return (
      <LoadErrorState
        size='section'
        title={`Couldn't load ${period.label}`}
        error={read.error}
        onRetry={read.refetch}
      />
    );
  const missing = spending && noData(spending, period);
  if (missing) return <BandMessage title={missing.title}>{missing.detail}</BandMessage>;
  if (period.running) return <SpendingFigure {...{period, spending, comparison, onCompare}} />;

  const counted = spending && countedDay(spending, period);
  const name = `Left over in ${period.label}${counted ? ' so far' : ''}`;
  if (!spending || !history)
    return (
      <PeriodFigure
        name={name}
        label={`Left over${counted ? ' so far' : ''}`}
        counted={undefined}
        testId='left-over-figure'
        figure={undefined}
        note={null}
      />
    );
  if (!hasData(history, period))
    return (
      <BandMessage title={`No cash flow for ${period.label}`}>
        Cash flow starts in {historyFrom(today).slice(0, 4)}.
      </BandMessage>
    );
  const leftOver = leftOverIn(history, period.at);
  const compared = comparedLeftOver(history, spending, comparison);
  const change =
    compared === null ? null : notableChange(leftOver - compared, spending, comparison);
  return (
    <PeriodFigure
      name={name}
      label={`Left over${counted ? ' so far' : ''}`}
      counted={undefined}
      testId='left-over-figure'
      figure={signed(leftOver, currency)}
      // Part of a period says nothing against whole ones.
      note={
        counted ? (
          `Your data ends on ${counted}`
        ) : (
          <FigureComparison
            change={change}
            against={<ComparisonMenu period={period} value={comparison} onChange={onCompare} />}
            currency={currency}
            moreIsGood
          />
        )
      }
    />
  );
}
