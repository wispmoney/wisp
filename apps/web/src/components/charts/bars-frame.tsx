import {ChevronRight} from 'lucide-react';
import type {MouseEventHandler, ReactNode, RefObject} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver, LineBone} from '@/components/core/line-bone';
import {TEXT_LOOK, TEXT_ROOM} from '@/components/core/text-look';
import {WidestLabel} from '@/components/core/widest-label';
import {cn} from '@/utils/cn';

import {barPath} from './bar-shapes';
import {
  type BarSeries,
  type BarsLook,
  type BesideBars,
  type FiguresOfBar,
  PERIODS,
  type PeriodBar,
  barLook,
  edgeOf,
  figuresOf,
  isKnown,
  longestFigures,
  nameOf,
  namesByWidth,
} from './period-bar';
import {ChartRoom} from './plot-frame';

const LONGEST_NAME = '28 Sep – 4 Oct 2026';
const LONGEST_WEEK = '28 Dec 2026 – 3 Jan 2027';
const SWITCHED = [PERIODS.week.title, PERIODS.month.title, PERIODS.year.title];
const LARGEST_ROOM = {cents: -99_999_999, counts: 99_999};
const NONE: readonly PeriodBar[] = [];
const MARK = {width: 8, height: 12};

type BarsFrameProps = BarsLook & {
  bars?: readonly PeriodBar[];
  at?: number;
  isLoading?: boolean;
  isGrey?: boolean;
  soFar?: boolean;
  linkRef?: RefObject<HTMLAnchorElement | null>;
  onTable?: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
};

export function BarsFrame({
  series,
  usual,
  beside = [],
  currency,
  linkLabel,
  by,
  bars = NONE,
  at = 0,
  isLoading = false,
  isGrey = false,
  soFar = false,
  linkRef,
  onTable,
  children,
}: BarsFrameProps) {
  const line = {series, currency, linkLabel};
  const values = bars.filter(isKnown).flatMap((bar) => bar.values);
  const steps = beside.filter(({drawnAs}) => drawnAs === 'steps');
  const hasLegend = usual !== undefined || series.length + steps.length > 1;
  const roomFor = (known: readonly number[]) => {
    const room = currency === null ? LARGEST_ROOM.counts : LARGEST_ROOM.cents;
    return Math.sign(room) * Math.max(Math.abs(room), ...known.map(Math.abs));
  };
  const widest: PeriodBar = {
    key: 'widest',
    tick: '',
    name: by !== 'payment' && currency !== null ? LONGEST_WEEK : LONGEST_NAME,
    state: 'partly-covered',
    values: series.map(() => roomFor(values)),
    link: linkLabel ? {to: '/'} : undefined,
  };
  const openTable = (
    <Button variant='text' disabled={!onTable} onClick={onTable}>
      <WidestLabel labels={by === 'payment' ? [] : SWITCHED} className='justify-items-end'>
        {PERIODS[by].title}
      </WidestLabel>
    </Button>
  );
  return (
    <div className='@container font-text'>
      <HoldRoom
        room={[
          <BarReading
            key='widest'
            bars={[widest]}
            beside={beside.map((one) => ({...one, values: [roomFor(one.values)]}))}
            at={0}
            {...line}
          />,
        ]}
      >
        {isLoading ? (
          <span className='flex min-h-control items-center'>
            <LineBone className='h-3 w-40' />
          </span>
        ) : (
          <div data-chart-reading=''>
            <BarReading bars={bars} beside={beside} at={at} linkRef={linkRef} {...line} />
          </div>
        )}
      </HoldRoom>
      {children}
      <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 wide:pointer-coarse:pb-1.25'>
        <HoldRoom
          room={[<Legend key='full' series={series} steps={steps} usual={usual?.label} soFar />]}
        >
          {isGrey && hasLegend ? (
            <LineBone className='h-3 w-24' />
          ) : (
            <Legend series={series} steps={steps} usual={usual?.label} soFar={soFar} />
          )}
        </HoldRoom>
        {isGrey ? <BoneOver>{openTable}</BoneOver> : openTable}
      </div>
    </div>
  );
}

type LoadingBarsProps = BarsLook & {count: number; isGrey?: boolean};

export function LoadingBars({count, ...look}: LoadingBarsProps) {
  return (
    <BarsFrame isLoading {...look}>
      <ChartRoom loadingIn={look.currency} bars={count} />
    </BarsFrame>
  );
}

function BarReading({
  bars,
  linkLabel,
  linkRef,
  ...shown
}: FiguresOfBar & {
  bars: readonly PeriodBar[];
  linkLabel?: string;
  linkRef?: RefObject<HTMLAnchorElement | null>;
}) {
  const bar = bars[shown.at];
  const known = bars.filter(isKnown);
  const figures = figuresOf(bar, shown);
  const link = bar && isKnown(bar) ? bar.link : undefined;
  const chevron = <ChevronRight aria-hidden />;
  return (
    <div className='flex min-h-control flex-wrap items-center justify-between gap-x-4 pb-1.5 text-control'>
      <p className='flex min-w-0 flex-wrap gap-x-3 text-ink-quiet tabular-nums'>
        <WidestLabel labels={namesByWidth(bars)} holdsHeight className='items-start'>
          {bar && nameOf(bar)}
        </WidestLabel>{' '}
        {longestFigures(known, shown).map(({label, longest}, i, {length}) => (
          <span key={label} className='grid *:col-start-1 *:row-start-1'>
            {longest.map((words) => (
              <span
                key={words}
                aria-hidden
                data-label={length > 1 ? `${label} ` : ''}
                className='invisible before:content-[attr(data-label)]'
              >
                <span
                  data-label={words}
                  className='font-semibold after:content-[attr(data-label)]'
                />
              </span>
            ))}
            {figures[i] && (
              <span>
                {length > 1 && `${label} `}
                <b className='font-semibold text-ink'>
                  <MoneyWords size='control'>{figures[i].words}</MoneyWords>
                </b>
              </span>
            )}
            {!figures[i] && i === 0 && <span>No data</span>}
          </span>
        ))}
      </p>
      {link && (
        <TextLink ref={linkRef} {...link}>
          {linkLabel}
          {chevron}
        </TextLink>
      )}
      {!link && known.some((one) => one.link) && (
        <span
          aria-hidden
          className={cn(TEXT_LOOK, TEXT_ROOM, 'invisible inline-flex items-center font-text')}
        >
          <span data-label={linkLabel} className='after:content-[attr(data-label)]' />
          {chevron}
        </span>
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
  steps,
  usual,
  soFar,
}: {
  series: readonly BarSeries[];
  steps: readonly BesideBars[];
  usual: string | undefined;
  soFar: boolean;
}) {
  return (
    <ul className='flex flex-wrap gap-x-4 text-detail text-ink-quiet *:flex *:items-center *:gap-1.5'>
      {series.length + steps.length > 1 &&
        series.map(({label, tone}) => (
          <li key={label}>
            <BarMark state='complete' tone={tone} />
            {label}
          </li>
        ))}
      {steps.map(({label}) => (
        <li key={label}>
          <i aria-hidden className='w-4.25 border-t-2 border-ink' />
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
          <BarMark state='so-far' tone={series[0].tone} />
          So far
        </li>
      )}
    </ul>
  );
}
