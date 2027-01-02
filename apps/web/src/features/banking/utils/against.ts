import type {SpendingComparison} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {dayLabel} from '@/utils/day-labels';

import {type Calendar, type ShownPeriod, comparedName} from './shown-period';

export type Against = {
  value: SpendingComparison;
  name: string;
  title: string;
  choice?: ReactNode;
  choiceRoom?: (name: string) => ReactNode;
  roundsSmallChanges?: boolean;
};

export function againstOf(
  period: ShownPeriod,
  value: SpendingComparison,
  calendar: Calendar,
): Against {
  const name = comparedName(period, value, calendar);
  return {value, name, title: value === 'usual' ? 'Usual' : name};
}

export const usualByOf = (
  {isRunning}: {isRunning?: boolean},
  {value}: Pick<Against, 'value'>,
  date: string,
) => (isRunning && value === 'usual' ? dayLabel(date) : undefined);
