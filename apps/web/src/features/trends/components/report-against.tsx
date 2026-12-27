import type {ComponentProps} from 'react';

import {type Against, againstOf} from '@/features/banking/utils/against';
import {
  type ShownPeriod,
  comparisonChoices,
  comparisonOf,
} from '@/features/banking/utils/shown-period';

import {balanceAgainst, balanceChoices} from '../utils/balance-days';
import {ComparisonChoice, ComparisonRoom} from './comparison-choice';
import type {ReportFigures} from './report-frame';

type Compared = Pick<ReportFigures, 'period' | 'compare' | 'calendar' | 'onCompare'>;

const chosenFrom = (
  options: ComponentProps<typeof ComparisonChoice>['options'],
  {value, name}: Pick<Against, 'value' | 'name'>,
  onChange: Compared['onCompare'],
): Pick<Against, 'choice' | 'choiceRoom'> => ({
  choice:
    options.length > 1 ? <ComparisonChoice {...{options, value, name, onChange}} /> : undefined,
  choiceRoom: (name) => <ComparisonRoom name={name} />,
});

export function flowAgainst({period, compare, calendar, onCompare}: Compared): Against {
  const against = againstOf(period, comparisonOf(compare, period), calendar);
  return {
    ...against,
    ...chosenFrom(comparisonChoices(period), against, onCompare),
    roundsSmallChanges: true,
  };
}

export function balanceAgainstOf(
  {period, compare, calendar, onCompare}: Compared,
  through: string,
): Against & {day: string} {
  const against = balanceAgainst(period, through, compare, calendar);
  return {...against, ...chosenFrom(balanceChoices(period, through, calendar), against, onCompare)};
}

export const comparedOnceEnded = ({interval}: ShownPeriod) =>
  `Left over is compared once the ${interval === 'custom' ? 'period' : interval} has ended`;
