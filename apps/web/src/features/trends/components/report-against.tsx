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

const choiceRoom = (name: string) => <ComparisonRoom name={name} />;

export function flowAgainst({period, compare, calendar, onCompare}: Compared): Against {
  const value = comparisonOf(compare, period);
  const against = againstOf(period, value, calendar);
  const options = comparisonChoices(period);
  return {
    ...against,
    roundsSmallChanges: true,
    choice:
      options.length > 1 ? (
        <ComparisonChoice
          options={options}
          value={value}
          name={against.name}
          onChange={onCompare}
        />
      ) : undefined,
    choiceRoom,
  };
}

export function balanceAgainstOf(
  {period, compare, calendar, onCompare}: Compared,
  through: string,
): Against & {day: string} {
  const against = balanceAgainst(period, through, compare, calendar);
  const options = balanceChoices(period, through, calendar);
  return {
    ...against,
    choice:
      options.length > 1 ? (
        <ComparisonChoice
          options={options}
          value={against.value}
          name={against.name}
          onChange={onCompare}
        />
      ) : undefined,
    choiceRoom,
  };
}

export const comparedOnceEnded = ({interval}: ShownPeriod) =>
  `Left over is compared once the ${interval === 'custom' ? 'period' : interval} has ended`;
