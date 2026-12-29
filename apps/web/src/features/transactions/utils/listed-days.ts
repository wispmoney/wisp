import type {DataCoverage, DateRange, ScopedSpendingPace} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';

type Report = Pick<ScopedSpendingPace, 'firstDate' | 'lastCoveredDay' | 'spending'>;
type ListedDays = {firstDate: string | null; lastCoveredDay: string | null; isKnown: boolean};

const KNOWN = {firstDate: null, lastCoveredDay: null, isKnown: true};

export function listedDays(
  {from, to}: DateRange,
  listed: readonly string[],
  coverage: Pick<DataCoverage, 'from' | 'accounts'>,
  report: Report | undefined,
): ListedDays {
  const accounts = coverage.accounts.filter(({bankAccountId}) => listed.includes(bankAccountId));
  const lastDays = accounts.flatMap(({coveredThrough}) => coveredThrough ?? []);
  if (listed.length === 0 || lastDays.length < listed.length) return KNOWN;
  const lastCoveredDay = lastDays.reduce((last, day) => (day > last ? day : last));
  if (from > lastCoveredDay) return {firstDate: null, lastCoveredDay, isKnown: false};
  if (!report?.lastCoveredDay || report.spending !== null) return KNOWN;
  const covered = accounts.flatMap(({ranges}) => ranges.filter((range) => range.from <= to));
  if (covered.some((range) => range.to >= from)) return KNOWN;
  const firstDate = [report.firstDate, ...covered.map((range) => range.from)].reduce(
    (first, day) => (first && day && day < first ? day : first),
  );
  if (!from) return {firstDate, lastCoveredDay, isKnown: firstDate === null || to >= firstDate};
  const uncounted = daysAfter(report.lastCoveredDay, 1);
  const rest = from > uncounted ? from : uncounted;
  return {firstDate, lastCoveredDay, isKnown: rest <= to && rest < coverage.from};
}
