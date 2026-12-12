import type {SpendingPace} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

export const LINE_WIDTH = 600;
export const LINE_HEIGHT = 112;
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
  const uncovered = (day: number) => pace.uncovered.some(({from, to}) => from <= day && day <= to);
  const runs: {from: number; to: number}[] = [];
  spent.forEach((_, index) => {
    const day = index + 1;
    if (uncovered(day)) return;
    const run = runs[runs.length - 1] as {from: number; to: number} | undefined;
    if (run?.to === day - 1) run.to = day;
    else runs.push({from: day, to: day});
  });
  const floor = y(0).toFixed(1);
  /** Each run of days with data, so the line breaks where days have none. */
  const coveredRuns = runs.map(({from, to}) => {
    const height = (day: number) => y(spent[day - 1]).toFixed(1);
    // A day on its own has no line to draw, so it takes a little width.
    const reach = from === to ? 0.3 : 0;
    const start = x(Math.max(1, from - reach)).toFixed(1);
    const end = x(Math.min(days, to + reach)).toFixed(1);
    const between = Array.from(
      {length: Math.max(0, to - from - 1)},
      (_, index) => `${x(from + index + 1).toFixed(1)},${height(from + index + 1)}`,
    );
    const line = [`${start},${height(from)}`, ...between, `${end},${height(to)}`].join(' ');
    return {from, line, area: `${start},${floor} ${line} ${end},${floor}`};
  });
  return {
    days,
    spent,
    usual,
    usualPoints: usual && points(usual),
    left: (day: number) => `${(x(day) / LINE_WIDTH) * 100}%`,
    top: (cents: number) => `${(y(cents) / LINE_HEIGHT) * 100}%`,
    runs: coveredRuns,
    uncovered,
  };
}
