import type {DataCoverage, DateRange, ScopedSpendingPace} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';

type Report = Pick<ScopedSpendingPace, 'lastCoveredDay' | 'spending'>;
type ListedDays = {firstDate: string | null; lastCoveredDay: string | null; isKnown: boolean};

const KNOWN = {firstDate: null, lastCoveredDay: null, isKnown: true};

export function listedDays(
  {from, to}: DateRange,
  listed: readonly string[],
  coverage: Pick<DataCoverage, 'from' | 'accounts'>,
  report: Report | undefined,
): ListedDays {
  const accounts = coverage.accounts.flatMap(
    ({bankAccountId, coveredFrom, coveredThrough, ranges}) =>
      listed.includes(bankAccountId) && coveredFrom && coveredThrough
        ? [{coveredFrom, coveredThrough, ranges}]
        : [],
  );
  const [firstDate] = accounts.map(({coveredFrom}) => coveredFrom).sort();
  const [lastCoveredDay] = accounts
    .map(({coveredThrough}) => coveredThrough)
    .sort()
    .reverse();
  if (!firstDate || !lastCoveredDay || accounts.length < listed.length) return KNOWN;
  const missing = {firstDate, lastCoveredDay, isKnown: false};
  if (to < firstDate || from > lastCoveredDay) return missing;
  if (from <= firstDate || !report?.lastCoveredDay || report.spending !== null) return KNOWN;
  if (accounts.some(({ranges}) => ranges.some((range) => range.from <= to && range.to >= from)))
    return KNOWN;
  const uncounted = daysAfter(report.lastCoveredDay, 1);
  const rest = from > uncounted ? from : uncounted;
  return rest <= to && rest < coverage.from ? KNOWN : missing;
}
