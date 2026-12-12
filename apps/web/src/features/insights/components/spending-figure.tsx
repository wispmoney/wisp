import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';

import {wholeCents} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

import {totalChange} from '../utils/spending-changes';
import {type SpendingPeriod, comparisonName, countedDay} from '../utils/spending-period';
import {FigureComparison, PeriodFigure} from './period-figure';

/** The period's spending and how it compares; without `spending`, the same lines with their values loading. */
export function SpendingFigure({
  period,
  spending,
  comparison,
}: {
  period: SpendingPeriod;
  spending: PeriodSpending | undefined;
  comparison: SpendingComparison;
}) {
  const counted = spending && countedDay(spending, period);
  return (
    <PeriodFigure
      name={`Spent in ${period.label}`}
      counted={counted}
      testId='spending-figure'
      figure={spending && wholeCents(toCents(spending.total.spending), spending.baseCurrency)}
      note={
        spending && (
          <FigureComparison
            change={totalChange(spending, comparison)}
            against={comparisonName(period, comparison)}
            by={counted && ` by ${counted}`}
            currency={spending.baseCurrency}
          />
        )
      }
    />
  );
}
