import {BAR_EDGE} from './bar-shapes';
import type {ChartLink} from './chart-link';

export type BarState = 'complete' | 'so-far' | 'partly-covered';

export type PeriodBar = {key: string; tick: string; name: string} & (
  {state: BarState; values: readonly number[]; link?: ChartLink} | {state: 'no-data'}
);

export type BarSeries = {label: string; tone: 'out' | 'in'};

export const TONE = {out: 'var(--color-spending)', in: 'var(--color-positive)'} as const;
export const PERIODS = {
  week: {title: 'Week by week', name: 'Week'},
  month: {title: 'Month by month', name: 'Month'},
  payment: {title: 'Payment by payment', name: 'Date'},
} as const;
export const STATE_WORDS = {
  complete: '',
  'so-far': 'so far',
  'partly-covered': 'some days missing',
} as const;
export type Known = Exclude<PeriodBar, {state: 'no-data'}>;
export const isKnown = (bar: PeriodBar): bar is Known => bar.state !== 'no-data';

export type BarsLook = {
  series: readonly [BarSeries] | readonly [BarSeries, BarSeries];
  usual?: {label: string; cents: number | null};
  currency: string;
  linkLabel?: string;
  by: keyof typeof PERIODS;
};

export const nameOf = (bar: PeriodBar) =>
  isKnown(bar) && STATE_WORDS[bar.state] ? `${bar.name}, ${STATE_WORDS[bar.state]}` : bar.name;

export const edgeOf = (state: BarState) => (state === 'complete' ? 0 : BAR_EDGE);

export function barLook(state: BarState, tone: BarSeries['tone'], ids: string) {
  const colour = TONE[tone];
  if (state === 'complete') return {fill: colour};
  const edge = {stroke: colour, strokeWidth: BAR_EDGE};
  if (state === 'so-far') return {...edge, fill: colour, fillOpacity: 0.14};
  return {...edge, fill: `url(#${ids}-${tone})`};
}
