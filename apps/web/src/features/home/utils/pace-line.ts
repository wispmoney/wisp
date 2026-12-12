import type {SpendingPace} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

export const LINE_WIDTH = 600;
export const LINE_HEIGHT = 80;
/** Without a usual month to compare with, a line of fewer days than this says nothing. */
const MIN_LONE_DAYS = 7;
/** Room for the line's end point at the top and its stroke at the bottom. */
const TOP = 6;
const BOTTOM = 2;

/** The month's spending and the usual one as points in a `LINE_WIDTH` by `LINE_HEIGHT` box; null for no line. */
export function paceLine(pace: SpendingPace) {
  const spent = pace.daily.map((entry) => toCents(entry.cumulative));
  if (spent.length === 0) return null;
  const usual = pace.usual?.daily.map((entry) => toCents(entry.average)) ?? null;
  if (!usual && spent.length < MIN_LONE_DAYS) return null;
  const days = usual ? pace.daysInMonth : spent.length;
  const all = [0, ...spent, ...(usual ?? [])];
  const top = Math.max(1, ...all);
  const bottom = Math.min(...all);
  const x = (day: number) => ((day - 1) / (days - 1)) * LINE_WIDTH;
  const y = (cents: number) =>
    LINE_HEIGHT - BOTTOM - ((cents - bottom) / (top - bottom)) * (LINE_HEIGHT - TOP - BOTTOM);
  const points = (series: number[]) =>
    series.map((cents, index) => `${x(index + 1).toFixed(1)},${y(cents).toFixed(1)}`).join(' ');
  return {
    days,
    spent,
    usual,
    spentPoints: points(spent),
    usualPoints: usual && points(usual),
    left: (day: number) => `${(x(day) / LINE_WIDTH) * 100}%`,
    top: (cents: number) => `${(y(cents) / LINE_HEIGHT) * 100}%`,
    /** Each run of days without data, from halfway the day before to halfway the day after. */
    gaps: pace.uncovered
      .filter(({from}) => from <= days)
      .map(({from, to}) => {
        const start = x(Math.max(1, from - 0.5));
        return {from, x: start, width: x(Math.min(days, to + 0.5)) - start};
      }),
    uncovered: (day: number) => pace.uncovered.some(({from, to}) => from <= day && day <= to),
  };
}
