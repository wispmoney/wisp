import type {ScopedSpendingPace} from '@wisp/contracts';

import {differenceWords} from '@/features/banking/utils/difference-words';
import {
  type Calendar,
  type ShownPeriod,
  besidePeriod,
  nameWithoutYear,
  shownPeriod,
} from '@/features/banking/utils/shown-period';
import {hasEndedWhole, spendingDays} from '@/features/banking/utils/spending-days';
import {isInFirstDays} from '@/utils/first-days';
import {areAmountsHidden} from '@/utils/hidden-amounts';

export function monthJustEnded(calendar: Calendar) {
  if (!isInFirstDays(calendar.today, calendar.startDay)) return undefined;
  const running = shownPeriod({}, calendar);
  return {running, ended: besidePeriod(running, -1, calendar)};
}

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
