import {ChevronRight} from 'lucide-react';
import type {MouseEventHandler, ReactNode, RefObject} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {LineBone} from '@/components/core/line-bone';
import {centsMoney} from '@/utils/money';

import {barPath} from './bar-shapes';
import {
  type BarSeries,
  type BarsLook,
  PERIODS,
  type PeriodBar,
  barLook,
  edgeOf,
  isKnown,
  nameOf,
} from './period-bar';
import {ChartRoom} from './plot-frame';

const LONGEST_NAME = '28 Sep – 4 Oct 2026';
const LARGEST_ROOM_CENTS = 99_999_999;
const MARK = {width: 8, height: 12};

type BarsFrameProps = BarsLook & {
  values?: readonly number[];
  bar?: PeriodBar;
  isLoading?: boolean;
  soFar?: boolean;
  linkRef?: RefObject<HTMLAnchorElement | null>;
  onTable?: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
};

export function BarsFrame({
  series,
  usual,
  currency,
  linkLabel,
  by,
  values = [],
  bar,
  isLoading = false,
  soFar = false,
  linkRef,
  onTable,
  children,
}: BarsFrameProps) {
  const line = {series, currency, linkLabel};
  const widest: PeriodBar = {
    key: 'widest',
    tick: '',
    name: LONGEST_NAME,
    state: 'partly-covered',
    values: series.map(() => -Math.max(LARGEST_ROOM_CENTS, ...values.map(Math.abs))),
    link: linkLabel ? {to: '/'} : undefined,
  };
  return (
    <div className='@container font-text'>
      <HoldRoom room={[<BarReading key='widest' bar={widest} {...line} />]}>
        {isLoading ? (
          <span className='flex min-h-control items-center'>
            <LineBone className='h-3 w-40' />
          </span>
        ) : (
          <div data-chart-reading=''>
            <BarReading bar={bar} linkRef={linkRef} {...line} />
          </div>
        )}
      </HoldRoom>
      {children}
      <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 wide:pointer-coarse:pb-1.25'>
        <HoldRoom room={[<Legend key='full' series={series} usual={usual?.label} soFar />]}>
          <Legend series={series} usual={usual?.label} soFar={soFar} />
        </HoldRoom>
        <Button variant='text' disabled={!onTable} onClick={onTable}>
          {PERIODS[by].title}
        </Button>
      </div>
    </div>
  );
}

export function LoadingBars({count, ...look}: BarsLook & {count: number}) {
  return (
    <BarsFrame isLoading {...look}>
      <ChartRoom loadingIn={look.currency} bars={count} />
    </BarsFrame>
  );
}

function BarReading({
  bar,
  series,
  currency,
  linkLabel,
  linkRef,
}: {
  bar: PeriodBar | undefined;
  series: readonly BarSeries[];
  currency: string;
  linkLabel?: string;
  linkRef?: RefObject<HTMLAnchorElement | null>;
}) {
  const known = bar && isKnown(bar) ? bar : undefined;
  return (
    <div className='flex min-h-control flex-wrap items-center justify-between gap-x-4 pb-1.5 text-control'>
      <p className='flex min-w-0 flex-wrap gap-x-3 text-ink-quiet tabular-nums'>
        {bar && <span>{nameOf(bar)}</span>}{' '}
        {known ? (
          known.values.map((cents, i) => (
            <span key={series[i].label}>
              {series.length > 1 && `${series[i].label} `}
              <b className='font-semibold text-ink'>
                <MoneyWords size='control'>{centsMoney(cents, currency)}</MoneyWords>
              </b>
            </span>
          ))
        ) : (
          <span>No data</span>
        )}
      </p>
      {known?.link && (
        <TextLink ref={linkRef} {...known.link}>
          {linkLabel}
          <ChevronRight aria-hidden />
        </TextLink>
      )}
    </div>
  );
}

function BarMark({state, tone}: {state: 'complete' | 'so-far'; tone: BarSeries['tone']}) {
  const {width, height} = MARK;
  return (
    <svg aria-hidden data-bar-mark={state} width={width} height={height} className='shrink-0'>
      <path
        {...barLook(state, tone, '')}
        d={barPath({left: 0, width}, height - edgeOf(state) / 2, 0, edgeOf(state))}
      />
    </svg>
  );
}

function Legend({
  series,
  usual,
  soFar,
}: {
  series: readonly BarSeries[];
  usual: string | undefined;
  soFar: boolean;
}) {
  return (
    <ul className='flex flex-wrap gap-x-4 text-detail text-ink-quiet *:flex *:items-center *:gap-1.5'>
      {series.length > 1 &&
        series.map(({label, tone}) => (
          <li key={label}>
            <BarMark state='complete' tone={tone} />
            {label}
          </li>
        ))}
      {usual && (
        <li>
          <i aria-hidden className='w-4.25 border-t-2 border-dashed border-usual' />
          {usual}
        </li>
      )}
      {soFar && (
        <li>
          <BarMark state='so-far' tone='out' />
          So far
        </li>
      )}
    </ul>
  );
}
