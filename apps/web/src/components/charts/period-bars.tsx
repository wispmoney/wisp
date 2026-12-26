import {type MouseEvent, type MouseEventHandler, useId, useRef, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import {barLabels} from './bar-labels';
import {barPath, barPlaces} from './bar-shapes';
import {BarsFrame} from './bars-frame';
import type {ChartLink} from './chart-link';
import {
  type BarSeries,
  type BarsLook,
  PERIODS,
  type PeriodBar,
  STATE_WORDS,
  TONE,
  barLook,
  edgeOf,
  isKnown,
  nameOf,
} from './period-bar';
import {ChartRoom, GridLines, MissingPattern, PlotFrame} from './plot-frame';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import {ReportTable} from './report-table';
import {useRowPlaces} from './use-row-places';
import {PLOT_HEIGHT, paymentScale, valueScale} from './value-scale';

type PeriodBarsProps = Omit<ReadingAreaProps, 'valueText' | 'onOpen'> &
  BarsLook & {bars: PeriodBar[] | undefined; onTable?: () => void};

const BAR_TOP = 8;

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
  const look = {series, usual, currency, linkLabel, by};
  const openTable: MouseEventHandler<HTMLButtonElement> = (event) => {
    if (onTable) return onTable();
    setOpener(event.currentTarget);
    setTableOpen(true);
  };
  return (
    <>
      <BarsFrame
        {...look}
        values={values}
        bar={bar}
        isLoading={!bars}
        soFar={known.some(({state}) => state === 'so-far')}
        linkRef={link}
        onTable={bars && bars.length > 0 ? openTable : undefined}
      >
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
      </BarsFrame>
      {bars && !onTable && (
        <Layer
          open={tableOpen}
          title={PERIODS[by].title}
          opener={opener}
          onClose={() => setTableOpen(false)}
        >
          <BarsTable
            {...look}
            caption={reading.label}
            bars={bars}
            onFollow={() => setTableOpen(false)}
          />
        </Layer>
      )}
    </>
  );
}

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

export function BarsTable({
  caption,
  by,
  bars,
  series,
  usual,
  currency,
  onFollow,
}: Omit<BarsLook, 'linkLabel'> & {
  caption: string;
  bars: PeriodBar[];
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
