import type {PeriodSpending} from '@wisp/contracts';

import {type SpendingPeriod, formatDay} from './spending-period';

/** A period outside the owner's data has nothing to total or compare; it says which days the data covers instead. */
export function noData(
  {firstDate, lastCoveredDay, through}: PeriodSpending,
  {label, end}: SpendingPeriod,
) {
  if (firstDate !== null && end < firstDate)
    return {
      title: `No data for ${label}`,
      detail: `Your data starts on ${formatDay(firstDate, 'd MMMM yyyy')}.`,
    };
  if (through !== null) return null;
  if (lastCoveredDay !== null && lastCoveredDay > end)
    return {title: `No data for ${label}`, detail: "Your data doesn't cover these days."};
  return {
    title: `No data for ${label} yet`,
    detail: lastCoveredDay
      ? `Your data ends on ${formatDay(lastCoveredDay, 'd MMMM yyyy')}.`
      : 'Your spending appears here once your transactions arrive.',
  };
}
