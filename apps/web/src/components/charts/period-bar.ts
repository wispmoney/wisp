import {formatCount} from '@/utils/count';
import {centsMoney} from '@/utils/money';

import type {ChartLink} from './chart-link';

export type BarState = 'complete' | 'so-far' | 'partly-covered';

export type PeriodBar = {key: string; tick: string; name: string} & (
  | {state: BarState; values: readonly number[]; transactions?: number; link?: ChartLink}
  | {state: 'no-data'}
);

export type BarSeries = {label: string; tone: 'out' | 'in' | 'count'; colour?: string};
export type BesideBars = {label: string; values: readonly number[]; drawnAs?: 'steps'};

const TONE = {
  out: 'var(--color-spending)',
  in: 'var(--color-positive)',
  count: 'var(--color-ink-quiet)',
} as const;
const colourOf = ({tone, colour = TONE[tone]}: BarSeries) => colour;
export const PERIODS = {
  week: {title: 'Week by week', name: 'Week'},
  month: {title: 'Month by month', name: 'Month'},
  year: {title: 'Year by year', name: 'Year'},
  payment: {title: 'Payment by payment', name: 'Date'},
} as const;
const STATE_WORDS = {
  complete: '',
  'so-far': 'so far',
  'partly-covered': 'some days missing',
} as const;
export type Known = Exclude<PeriodBar, {state: 'no-data'}>;
export const isKnown = (bar: PeriodBar): bar is Known => bar.state !== 'no-data';

export type LinkLabel = string | {of: (bar: Known) => string; room: readonly string[]};

export type BarsLook = {
  series: readonly [BarSeries] | readonly [BarSeries, BarSeries];
  usual?: {label: string; cents: number | null};
  beside?: readonly BesideBars[];
  currency: string | null;
  linkLabel?: LinkLabel;
  by: keyof typeof PERIODS;
};

export const stateOf = (bar: PeriodBar) => (isKnown(bar) && STATE_WORDS[bar.state]) || undefined;
export const MISSING_DAYS = STATE_WORDS['partly-covered'];
export const hasMissingDays = ({state}: PeriodBar) => state === 'partly-covered';
export const nameOf = (bar: PeriodBar) => [bar.name, stateOf(bar)].filter(Boolean).join(', ');

export type FiguresOfBar = {
  series: readonly BarSeries[];
  beside: readonly BesideBars[];
  at: number;
  currency: string | null;
};

export const wordsOf = (value: number, currency: string | null) =>
  currency === null ? formatCount(value) : centsMoney(value, currency);

export function figuresOf(
  bar: PeriodBar | undefined,
  {series, beside, at, currency}: FiguresOfBar,
) {
  if (!bar || !isKnown(bar)) return [];
  return [
    ...bar.values.map((value, i) => ({label: series[i].label, value})),
    ...beside.map(({label, values}) => ({label, value: values[at]})),
  ].map(({label, value}) => ({label, words: wordsOf(value, currency)}));
}

export const nameBesideFigures = (bar: PeriodBar) => (hasMissingDays(bar) ? bar.name : nameOf(bar));
export const namesByWidth = (bars: readonly PeriodBar[]) => [
  ...new Set(bars.map((bar) => nameBesideFigures(bar).replace(/\d/g, '0'))),
];

export const longestFigures = (
  bars: readonly Known[],
  {series, beside, currency}: Omit<FiguresOfBar, 'at'>,
) =>
  [
    ...series.map(({label}, i) => ({label, values: bars.map(({values}) => values[i])})),
    ...beside,
  ].map(({label, values}) => ({
    label,
    longest: [...new Set([Math.min(...values), Math.max(...values)].filter(Number.isFinite))].map(
      (value) => wordsOf(value, currency),
    ),
  }));

export type BarPart = 'tip' | 'head' | 'foot' | 'open' | 'stripe' | 'between';

export const barShade = (series: BarSeries, part: BarPart, isChosen = false) =>
  `color-mix(in srgb, ${colourOf(series)} var(--bar-${isChosen ? 'chosen-' : ''}${part}), var(--color-paper))`;
