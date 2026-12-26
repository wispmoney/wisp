import {ChevronRight} from 'lucide-react';
import {type MouseEvent, type RefObject, useId, useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {LineBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import {barLabels} from './bar-labels';
import {BAR_EDGE, barPath, barPlaces} from './bar-shapes';
import type {ChartLink} from './chart-link';
import {ChartRoom, GridLines, MissingPattern, PlotFrame} from './plot-frame';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import {ReportTable} from './report-table';
import {useRowPlaces} from './use-row-places';
import {PLOT_HEIGHT, paymentScale, valueScale} from './value-scale';

export type BarState = 'complete' | 'so-far' | 'partly-covered';

export type PeriodBar = {key: string; tick: string; name: string} & (
  {state: BarState; values: readonly number[]; link?: ChartLink} | {state: 'no-data'}
);

export type BarSeries = {label: string; tone: 'out' | 'in'};

type PeriodBarsProps = Omit<ReadingAreaProps, 'valueText' | 'onOpen'> & {
  bars: PeriodBar[] | undefined;
  series: readonly [BarSeries] | readonly [BarSeries, BarSeries];
  usual?: {label: string; cents: number | null};
  currency: string;
  linkLabel?: string;
  by: keyof typeof PERIODS;
  onTable?: () => void;
};

const TONE = {out: 'var(--color-spending)', in: 'var(--color-positive)'} as const;
const PERIODS = {
  week: {title: 'Week by week', name: 'Week'},
  month: {title: 'Month by month', name: 'Month'},
  payment: {title: 'Payment by payment', name: 'Date'},
} as const;
const STATE_WORDS = {
  complete: '',
  'so-far': 'so far',
  'partly-covered': 'some days missing',
} as const;
const LONGEST_NAME = '28 Sep – 4 Oct 2026';
const LARGEST_ROOM_CENTS = 99_999_999;
const BAR_TOP = 8;
const MARK = {width: 8, height: 12};

type Known = Exclude<PeriodBar, {state: 'no-data'}>;
const isKnown = (bar: PeriodBar): bar is Known => bar.state !== 'no-data';

export function PeriodBars({
  bars,
  series,
  usual,
  currency,
  linkLabel,
  by,
  onTable,
  ...reading
}: PeriodBarsProps) {
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const bar = bars?.[reading.at];
  const known = (bars ?? []).filter(isKnown);
  const values = known.flatMap(({values}) => values);
  const reached = [...values, usual?.cents ?? 0];
  const scale =
    by === 'payment' ? paymentScale(reached, BAR_TOP) : valueScale(reached, {top: BAR_TOP});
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
        {bars ? (
          <div data-chart-reading=''>
            <BarReading bar={bar} linkRef={link} {...line} />
          </div>
        ) : (
          <span className='flex min-h-control items-center'>
            <LineBone className='h-3 w-40' />
          </span>
        )}
      </HoldRoom>
      {bars ? (
        <PlotFrame ticks={scale.ticks} y={scale.y} currency={currency}>
          <BarsPlot
            {...reading}
            {...scale}
            bars={bars}
            series={series}
            usual={usual?.cents ?? null}
            namesOnce={by === 'payment'}
            valueText={bar ? spokenBar(bar, series, usual, currency) : ''}
            onOpen={() => link.current?.click()}
          />
        </PlotFrame>
      ) : (
        <ChartRoom />
      )}
      <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 wide:pointer-coarse:pb-1.25'>
        <HoldRoom room={[<Legend key='full' series={series} usual={usual?.label} soFar />]}>
          <Legend
            series={series}
            usual={usual?.label}
            soFar={known.some(({state}) => state === 'so-far')}
          />
        </HoldRoom>
        <Button
          variant='text'
          disabled={!bars || bars.length === 0}
          onClick={(event) => {
            if (onTable) return onTable();
            setOpener(event.currentTarget);
            setTableOpen(true);
          }}
        >
          {PERIODS[by].title}
        </Button>
      </div>
      {bars && !onTable && (
        <Layer
          open={tableOpen}
          title={PERIODS[by].title}
          opener={opener}
          onClose={() => setTableOpen(false)}
        >
          <BarsTable
            caption={reading.label}
            by={by}
            bars={bars}
            series={series}
            usual={usual}
            currency={currency}
            onFollow={() => setTableOpen(false)}
          />
        </Layer>
      )}
    </div>
  );
}

const nameOf = (bar: PeriodBar) =>
  isKnown(bar) && STATE_WORDS[bar.state] ? `${bar.name}, ${STATE_WORDS[bar.state]}` : bar.name;

function spokenBar(
  bar: PeriodBar,
  series: readonly BarSeries[],
  usual: PeriodBarsProps['usual'],
  currency: string,
) {
  if (!isKnown(bar)) return `${bar.name}, no data`;
  const amounts = bar.values.map((cents, i) => `${series[i].label} ${centsMoney(cents, currency)}`);
  const compared = usual && usual.cents !== null;
  return [
    nameOf(bar),
    ...amounts,
    ...(compared ? [`${usual.label} ${centsMoney(usual.cents!, currency)}`] : []),
  ].join(', ');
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

function BarsPlot({
  bars,
  series,
  usual,
  ticks,
  y,
  namesOnce,
  ...reading
}: ReadingAreaProps & {
  bars: PeriodBar[];
  series: readonly BarSeries[];
  usual: number | null;
  ticks: number[];
  y: (cents: number) => number;
  namesOnce: boolean;
}) {
  const ids = useId();
  const row = useRef<HTMLDivElement>(null);
  const {
    width,
    height,
    places: labels,
  } = useRowPlaces(row, bars.map(({tick}) => tick).join('|'), barLabels);
  const isNamed = (at: number) =>
    at >= 0 &&
    !(namesOnce && at > 0 && bars[labels[at].index]?.tick === bars[labels[at - 1].index]?.tick);
  const down = (cents: number) => (y(cents) / PLOT_HEIGHT) * height;
  const [top, bottom] = [down(ticks[ticks.length - 1]), down(ticks[0])];
  const places = barPlaces(width, bars.length, series.length);
  const slot = width / Math.max(1, bars.length);
  const hatch = `url(#${ids}-hatch)`;
  const drawn = (
    <div aria-hidden className='absolute inset-0'>
      <svg className='absolute inset-0 size-full overflow-visible'>
        <defs>
          <MissingPattern id={`${ids}-hatch`} />
          {series.map(({tone}) => (
            <StripedPattern key={tone} id={`${ids}-${tone}`} colour={TONE[tone]} />
          ))}
        </defs>
        {bars.length > 0 && (
          <g data-chart-read=''>
            <rect
              x={slot * reading.at}
              width={slot}
              y={top}
              height={height - top}
              rx='4'
              fill='var(--color-tint)'
            />
            <rect
              x={slot * reading.at}
              width={slot}
              y={height}
              height='2'
              fill='var(--color-action)'
            />
          </g>
        )}
        <GridLines ticks={ticks} y={down} width={width} />
        {bars.length === 0 && (
          <rect width={width} y={top} height={bottom - top} fill={hatch} data-bar='no-data' />
        )}
        {bars.map((bar, index) =>
          isKnown(bar) ? (
            bar.values.map((cents, i) => (
              <path
                key={`${bar.key}-${series[i].tone}`}
                data-bar={bar.state}
                data-tone={series[i].tone}
                {...barLook(bar.state, series[i].tone, ids)}
                d={barPath(places[index][i], down(0), down(cents), edgeOf(bar.state))}
              />
            ))
          ) : (
            <rect
              key={bar.key}
              data-bar='no-data'
              x={slot * index}
              width={slot}
              y={top}
              height={bottom - top}
              fill={hatch}
            />
          ),
        )}
        {usual !== null && (
          <>
            <path
              d={`M0 ${down(usual)} H${width}`}
              stroke='var(--color-paper)'
              strokeWidth='4'
              data-usual-edge=''
            />
            <path
              data-testid='usual-line'
              d={`M0 ${down(usual)} H${width}`}
              stroke='var(--color-usual)'
              strokeWidth='1.6'
              strokeDasharray='4 4'
            />
          </>
        )}
      </svg>
      <div
        ref={row}
        data-chart-labels=''
        className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] h-[1lh] text-tick text-ink-quiet'
      >
        {bars.map(({key, tick}, index) => {
          const at = labels.findIndex((label) => label.index === index);
          const placed = isNamed(at) ? labels[at] : undefined;
          return (
            <span
              key={key}
              className={cn('absolute left-0 whitespace-nowrap', !placed && 'invisible')}
              style={{left: placed?.left}}
            >
              {tick}
            </span>
          );
        })}
      </div>
    </div>
  );
  if (bars.length === 0)
    return (
      <div role='img' aria-label={`${reading.label}, no data`} className='relative'>
        {drawn}
      </div>
    );
  return (
    <ReadingArea
      count={bars.length}
      indexAt={(share) => Math.min(bars.length - 1, Math.floor(share * bars.length))}
      {...reading}
    >
      {drawn}
    </ReadingArea>
  );
}

const edgeOf = (state: BarState) => (state === 'complete' ? 0 : BAR_EDGE);

function barLook(state: BarState, tone: BarSeries['tone'], ids: string) {
  const colour = TONE[tone];
  if (state === 'complete') return {fill: colour};
  const edge = {stroke: colour, strokeWidth: BAR_EDGE};
  if (state === 'so-far') return {...edge, fill: colour, fillOpacity: 0.14};
  return {...edge, fill: `url(#${ids}-${tone})`};
}

function StripedPattern({id, colour}: {id: string; colour: string}) {
  return (
    <pattern
      id={id}
      width='5'
      height='5'
      patternUnits='userSpaceOnUse'
      patternTransform='rotate(45)'
    >
      <rect width='2' height='5' fill={colour} />
    </pattern>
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

export function BarsTable({
  caption,
  by,
  bars,
  series,
  usual,
  currency,
  onFollow,
}: {
  caption: string;
  by: keyof typeof PERIODS;
  bars: PeriodBar[];
  series: readonly BarSeries[];
  usual: PeriodBarsProps['usual'];
  currency: string;
  onFollow?: () => void;
}) {
  const money = (cents: number) => centsMoney(cents, currency);
  const follows = ({onClick, ...link}: ChartLink): ChartLink => ({
    ...link,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (!opensNewTab(event)) onFollow?.();
      onClick?.(event);
    },
  });
  const texts = bars.flatMap((bar) => (isKnown(bar) ? bar.values.map(money) : []));
  const usualText = usual && usual.cents !== null ? money(usual.cents) : undefined;
  return (
    <ReportTable
      caption={caption}
      names={{label: PERIODS[by].name, room: 'period'}}
      columns={series.map(({label}) => label)}
      longest={longestOf([money(0), usualText ?? '', ...texts].map((text) => ({text})))}
      rows={[
        ...bars.map((bar) => ({
          key: bar.key,
          name: bar.name,
          detail: isKnown(bar) ? capitalized(STATE_WORDS[bar.state]) : undefined,
          cells: isKnown(bar)
            ? bar.values.map((cents) => ({
                text: money(cents),
                link: bar.link && follows(bar.link),
              }))
            : ('no-data' as const),
        })),
        ...(usualText
          ? [
              {
                key: 'usual',
                name: usual!.label,
                cells: [{text: usualText}, ...series.slice(1).map(() => null)],
              },
            ]
          : []),
      ]}
    />
  );
}

const capitalized = (words: string) =>
  words ? words[0].toUpperCase() + words.slice(1) : undefined;
