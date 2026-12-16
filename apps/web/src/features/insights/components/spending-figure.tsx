import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';

import {wholeCents} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

import {totalChange} from '../utils/spending-changes';
import {type SpendingPeriod, countedDay} from '../utils/spending-period';
import {ComparisonMenu} from './period-controls';
import {FigureComparison, PeriodFigure} from './period-figure';

/** The period's spending and how it compares; without `spending`, the same lines with their values loading. */
export function SpendingFigure({
  period,
  spending,
  comparison,
  onCompare,
}: {
  period: SpendingPeriod;
  spending: PeriodSpending | undefined;
  comparison: SpendingComparison;
  onCompare: (comparison: SpendingComparison) => void;
}) {
  const counted = spending && countedDay(spending, period);
  return (
    <PeriodFigure
      name={`Spent in ${period.label}`}
      label='Spent'
      counted={counted}
      testId='spending-figure'
      figure={spending && wholeCents(toCents(spending.total.spending), spending.baseCurrency)}
      note={
        spending && (
          <FigureComparison
            change={totalChange(spending, comparison)}
            against={<ComparisonMenu period={period} value={comparison} onChange={onCompare} />}
            currency={spending.baseCurrency}
          />
        )
      }
    />
  );
}
