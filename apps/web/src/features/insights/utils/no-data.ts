import type {ScopedPeriodSpending} from '@wisp/contracts';

import {type SpendingPeriod, formatDay} from './spending-period';

export const noDataYet = (label: string) => `No data for ${label} yet`;

export function noData(
  {firstDate, lastCoveredDay, through}: ScopedPeriodSpending,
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
    title: noDataYet(label),
    detail: lastCoveredDay
      ? `Your data ends on ${formatDay(lastCoveredDay, 'd MMMM yyyy')}.`
      : 'Your spending appears here once your transactions arrive.',
  };
}
