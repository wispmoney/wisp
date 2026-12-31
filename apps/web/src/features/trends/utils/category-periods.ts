import {monthsAfter} from '@/features/banking/utils/owner-months';
import {
  type Calendar,
  type ShownPeriod,
  besidePeriod,
  periodSearch,
  shownPeriod,
} from '@/features/banking/utils/shown-period';
import {datedRangeLabel} from '@/utils/day-labels';
import {HISTORY_YEARS} from '@/utils/history';

import type {CategorySearch} from '../types/trends-search';
import type {CategoryFigures} from './category-figures';

export type CategoryPeriod = {
  key: string;
  start: string;
  end: string;
  opened: ShownPeriod | undefined;
};

type PeriodChoice = {
  key: string;
  label: string;
  spokenLabel?: string;
  search: Pick<CategorySearch, 'span' | 'interval' | 'period' | 'to'>;
};

const MONTHS = {'6m': 6, '12m': 12} as const;
const USUAL_SPAN = '12m';
const SPANS = [
  {key: 'month', label: 'This month'},
  {key: '6m', label: '6 months'},
  {key: '12m', label: '12 months'},
] as const;
const MOST_YEARS = 5;
const YEARS_BESIDE_EARLIER = 4;

const NOT_A_SPAN = {span: undefined};
const NOT_A_PERIOD = {interval: undefined, period: undefined, to: undefined};

const daysOf = ({start, end}: ShownPeriod) => ({start, end});
const yearKey = ({start}: Pick<ShownPeriod, 'start'>) => `year-${start.slice(0, 4)}`;

function openedPeriod(search: CategorySearch, calendar: Calendar) {
  if (!search.period || search.period > calendar.today) return undefined;
  const opened = shownPeriod(search, calendar);
  return opened.interval === (search.interval ?? 'month') ? opened : undefined;
}

function longestStart(calendar: Calendar) {
  const {start} = shownPeriod({interval: 'year', period: calendar.today}, calendar);
  return monthsAfter(start, -12 * (HISTORY_YEARS - 1), calendar.startDay);
}

export function categoryPeriod(search: CategorySearch, calendar: Calendar): CategoryPeriod {
  const thisMonth = shownPeriod({}, calendar);
  const opened = openedPeriod(search, calendar);
  const isThisMonth = opened?.interval === 'month' && opened.start === thisMonth.start;
  if (opened && !isThisMonth) {
    const key = opened.interval === 'year' ? yearKey(opened) : 'opened';
    return {key, start: opened.start, end: opened.end, opened};
  }
  const span = opened ? 'month' : (search.span ?? USUAL_SPAN);
  if (span === 'month') return {key: span, ...daysOf(thisMonth), opened: thisMonth};
  const long = {key: span, end: thisMonth.end, opened: undefined};
  if (span === 'all') return {...long, start: longestStart(calendar)};
  let first = thisMonth;
  for (let month = 1; month < MONTHS[span]; month++) first = besidePeriod(first, -1, calendar);
  return {...long, start: first.start};
}

export function monthsOf({start, end}: Pick<CategoryPeriod, 'start' | 'end'>, calendar: Calendar) {
  const months: ShownPeriod[] = [];
  let month = shownPeriod({interval: 'month', period: start}, calendar);
  while (month.start <= end) {
    months.push(month);
    month = besidePeriod(month, 1, calendar);
  }
  return months;
}

export function periodChoices(
  {key, opened}: CategoryPeriod,
  firstDate: string,
  calendar: Calendar,
): {shown: PeriodChoice[]; earlier: PeriodChoice[]} {
  const years: PeriodChoice[] = [];
  let year = shownPeriod({interval: 'year', period: calendar.today}, calendar);
  while (year.end >= firstDate) {
    years.push({
      key: yearKey(year),
      label: year.start.slice(0, 4),
      search: {...NOT_A_SPAN, ...periodSearch(year.query)},
    });
    year = besidePeriod(year, -1, calendar);
  }
  const spans = SPANS.map(({key, label}) => ({
    key,
    label,
    search: {...NOT_A_PERIOD, span: key === USUAL_SPAN ? undefined : key},
  }));
  const reachesAll = firstDate >= longestStart(calendar);
  const all = {
    key: 'all',
    label: reachesAll ? 'All' : `${HISTORY_YEARS} years`,
    spokenLabel: reachesAll ? undefined : `Last ${HISTORY_YEARS} years`,
    search: {...NOT_A_PERIOD, span: 'all' as const},
  };
  const besides = years.length > MOST_YEARS ? YEARS_BESIDE_EARLIER : MOST_YEARS;
  const [shown, earlier] = [[...spans, all, ...years.slice(0, besides)], years.slice(besides)];
  const isOffered = [...shown, ...earlier].some((choice) => choice.key === key);
  const own = opened &&
    !isOffered && {
      key,
      label: opened.name,
      search: {...NOT_A_SPAN, ...periodSearch(opened.query)},
    };
  return {shown: own ? [own, ...shown] : shown, earlier};
}

const MONTHS_IN_A_YEAR = 12;

export function datesUnsaid(
  {from, by, bars}: Pick<CategoryFigures, 'from' | 'by' | 'bars'>,
  through: string,
  {key, opened}: Pick<CategoryPeriod, 'key' | 'opened'>,
  {today, startDay}: Calendar,
) {
  const isNamedInTab = key === 'opened' || (opened !== undefined && startDay === 1);
  const areMonthsClear =
    startDay === 1 && by === 'month' && bars.length > 1 && bars.length <= MONTHS_IN_A_YEAR;
  return isNamedInTab || areMonthsClear ? undefined : datedRangeLabel(from, through, today);
}
