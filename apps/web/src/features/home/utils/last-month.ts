import {MIN_USUAL_PERIODS, type ScopedSpendingPace} from '@wisp/contracts';

import {differenceWords} from '@/features/banking/utils/difference-words';
import {daysIn} from '@/features/banking/utils/report-period';
import {
  type Calendar,
  type ShownPeriod,
  besidePeriod,
  nameWithoutYear,
} from '@/features/banking/utils/shown-period';
import {hasEndedWhole, spendingDays} from '@/features/banking/utils/spending-days';
import {areAmountsHidden} from '@/utils/hidden-amounts';

const FIRST_DAYS = 7;

export function monthJustEnded(period: ShownPeriod, calendar: Calendar) {
  const isNew = daysIn({from: period.start, to: calendar.today}) <= FIRST_DAYS;
  return period.interval === 'month' && period.isRunning && isNew
    ? besidePeriod(period, -1, calendar)
    : undefined;
}

export const canCompareMonthBefore = (
  {usual}: ScopedSpendingPace,
  period: ShownPeriod,
  calendar: Calendar,
) =>
  usual !== null &&
  usual.periods.length > MIN_USUAL_PERIODS &&
  usual.periods.includes(besidePeriod(period, -1, calendar).start);

export function endedWords(month: ShownPeriod, pace: ScopedSpendingPace, today: string) {
  const {counted} = spendingDays(pace, {against: 'usual', today});
  if (!hasEndedWhole(pace, today) || !pace.baseCurrency || !counted) return undefined;
  const {through, compared} = counted;
  if (through === null || compared === null) return undefined;
  const {difference, words, joint} = differenceWords({through, compared}, pace.baseCurrency);
  const before = difference === 0 ? 'the ' : 'at ';
  const isWord = difference === 0 || areAmountsHidden();
  return `${nameWithoutYear(month)} ended ${isWord ? before + words.toLowerCase() : words} ${joint} usual`;
}
