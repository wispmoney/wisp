import {Fragment, type MouseEvent, type MouseEventHandler, useId, useRef, useState} from 'react';

import {DataTable} from '@/components/core/data-table';
import {Layer} from '@/components/core/layer';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {spokenAmount} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import {barLabels} from './bar-labels';
import {Bar} from './bar-marks';
import {barPlacer} from './bar-shapes';
import {BarsFrame} from './bars-frame';
import type {ChartLink} from './chart-link';
import {ChartPin} from './chart-pin';
import {
  type BarSeries,
  type BarsLook,
  type BesideBars,
  type FiguresOfBar,
  PERIODS,
  type PeriodBar,
  figuresOf,
  isKnown,
  nameOf,
  stateOf,
  valuesBySeries,
  wordsOf,
} from './period-bar';
import {ChartRoom, PlotFrame} from './plot-frame';
import {GridLines, MissingPattern} from './plot-lines';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import {DetailedName, ReportTable} from './report-table';
import {usePin} from './use-pin';
import {useRowPlaces} from './use-row-places';
import {PLOT_HEIGHT, paymentScale, valueScale} from './value-scale';

type PeriodBarsProps = Omit<ReadingAreaProps, 'valueText' | 'description' | 'onOpen' | 'onPoint'> &
  BarsLook & {
    bars: PeriodBar[] | undefined;
    onPoint?: ReadingAreaProps['onPoint'];
    tableInHeading?: boolean;
  };

const BAR_TOP = 8;

export function PeriodBars({
  bars,
  series,
  usual,
  beside = [],
  currency,
  linkLabel,
  by,
  onPoint,
  tableInHeading = false,
  ...reading
}: PeriodBarsProps) {
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const shown = pointed ?? reading.at;
  const bar = bars?.[reading.at];
  const known = (bars ?? []).filter(isKnown);
  const values = known.flatMap(({values}) => values);
  const steps = beside.filter(({drawnAs}) => drawnAs === 'steps');
  const reached = [...values, usual?.cents ?? 0, ...steps.flatMap((line) => line.values)];
  const scale =
    by === 'payment'
      ? paymentScale(reached, BAR_TOP)
      : valueScale(reached, {top: BAR_TOP, smallest: currency === null ? 1 : 100});
  const look = {series, usual, beside, currency, linkLabel, by};
  const openTable: MouseEventHandler<HTMLButtonElement> = (event) => {
    setOpener(event.currentTarget);
    setTableOpen(true);
  };
  return (
    <>
      <BarsFrame
        {...look}
        bars={bars}
        at={shown}
        isLoading={!bars}
        linkRef={link}
        tableInHeading={tableInHeading}
        onTable={bars && bars.length > 0 ? openTable : undefined}
      >
        {bars ? (
          <PlotFrame
            ticks={scale.ticks}
            y={scale.y}
            currency={currency}
            above={usual && usual.cents !== null && <UsualName>{usual.label}</UsualName>}
          >
            <BarsPlot
              {...reading}
              {...scale}
              shown={shown}
              onPoint={(index) => {
                setPointed(index);
                onPoint?.(index);
              }}
              bars={bars}
              series={series}
              usual={usual}
              steps={steps}
              namesOnce={by === 'payment'}
              valueText={
                bar ? spokenBar(bar, {series, usual, beside, at: reading.at, currency}) : ''
              }
              description={`${PERIODS[by].title} shows these figures in a table.`}
              onOpen={() => link.current?.click()}
            />
          </PlotFrame>
        ) : (
          <ChartRoom />
        )}
      </BarsFrame>
      {bars && !tableInHeading && (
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
  {usual, ...figures}: FiguresOfBar & Pick<PeriodBarsProps, 'usual'>,
) {
  if (!isKnown(bar)) return `${bar.name}, no data`;
  const compared = usual && usual.cents !== null;
  const spoken = (words: string) => (figures.currency === null ? words : spokenAmount(words));
  return [
    nameOf(bar),
    ...figuresOf(bar, figures).map(({label, words}) => `${label} ${spoken(words)}`),
    ...(compared ? [`${usual.label} ${spoken(wordsOf(usual.cents!, figures.currency))}`] : []),
  ].join(', ');
}

function BarsPlot({
  bars,
  shown,
  series,
  usual,
  steps,
  ticks,
  y,
  namesOnce,
  ...reading
}: ReadingAreaProps & {
  bars: PeriodBar[];
  shown: number;
  series: readonly BarSeries[];
  usual: BarsLook['usual'];
  steps: readonly BesideBars[];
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
  const tickAt = (at: number) => {
    const label = labels[at];
    return label && bars[label.index]?.tick;
  };
  const isNamed = (at: number) =>
    !(namesOnce && [tickAt(at - 1), bars[shown]?.tick].includes(tickAt(at)));
  const down = (cents: number) => (y(cents) / PLOT_HEIGHT) * height;
  const [top, bottom] = [down(Math.max(...ticks)), down(Math.min(...ticks))];
  const placeOf = barPlacer(width, bars.length, series.length);
  const slot = width / Math.max(1, bars.length);
  const hatch = `url(#${ids}-hatch)`;
  const line = usual && usual.cents !== null ? down(usual.cents) : null;
  const {ref: pin, at: pinAt, covers} = usePin(slot * (shown + 0.5), width);
  const drawn = (
    <div aria-hidden className='absolute inset-0'>
      <svg className='absolute inset-0 size-full overflow-visible'>
        <defs>
          <MissingPattern id={`${ids}-hatch`} />
        </defs>
        <GridLines ticks={ticks} y={down} width={width} />
        {bars.length === 0 && (
          <rect width={width} y={top} height={bottom - top} fill={hatch} data-bar='no-data' />
        )}
        {line !== null && (
          <path
            data-testid='usual-line'
            d={`M0 ${line} H${width}`}
            stroke='var(--color-usual)'
            strokeWidth='1.6'
            strokeDasharray='4 4'
          />
        )}
        {bars.map((bar, index) =>
          isKnown(bar) ? (
            valuesBySeries(bar, series).map(({series: one, value: cents}, i) => (
              <Bar
                key={`${bar.key}-${one.tone}`}
                series={one}
                state={bar.state}
                isChosen={index === shown}
                place={placeOf(index, i)}
                base={down(0)}
                end={down(cents)}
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
        {steps.map(({label, values}) => {
          const path = stepsPath(values.map(down), slot);
          return (
            <Fragment key={label}>
              <path d={path} fill='none' stroke='var(--color-paper)' strokeWidth='5' />
              <path
                data-chart-steps=''
                d={path}
                fill='none'
                stroke={STEPS_COLOUR}
                strokeWidth='2'
              />
            </Fragment>
          );
        })}
      </svg>
      <div
        ref={row}
        data-chart-labels=''
        className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] h-[1lh] text-tick text-ink-quiet'
      >
        {bars.map(({key, tick}, index) => {
          const at = labels.findIndex((label) => label.index === index);
          const label = labels[at];
          const placed = label && isNamed(at) && !covers(label) ? label : undefined;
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
      {bars.length > 0 && (
        <ChartPin
          key={bars[shown]?.key}
          ref={pin}
          className='top-[calc(100%+var(--spacing-tick-gap)+0.5lh)] -translate-y-1/2'
          style={{left: pinAt}}
        >
          {bars[shown]?.tick}
        </ChartPin>
      )}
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

const UsualName = ({children}: {children: string}) => (
  <span
    data-usual-name=''
    className='flex items-center justify-end gap-1.5 pb-0.5 text-tick text-ink-quiet'
  >
    <i aria-hidden className='w-4.25 border-t-2 border-dashed border-usual' />
    {children}
  </span>
);

const STEPS_COLOUR = 'var(--color-ink)';
const stepsPath = (tops: readonly number[], slot: number) =>
  tops.map((top, index) => `${index === 0 ? 'M0 ' : 'V'}${top} H${slot * (index + 1)}`).join(' ');

const newestFirst = <Row,>(bars: PeriodBar[], rowOf: (bar: PeriodBar, at: number) => Row) =>
  bars.map(rowOf).reverse();

export function BarsTable({
  caption,
  by,
  bars,
  series,
  usual,
  beside = [],
  currency,
  onFollow,
}: Omit<BarsLook, 'linkLabel'> & {
  caption: string;
  bars: PeriodBar[];
  onFollow?: () => void;
}) {
  if (currency === null)
    return (
      <DataTable
        label={caption}
        names='short'
        head={[PERIODS[by].name, ...[...series, ...beside].map(({label}) => label)]}
        rows={newestFirst(bars, (bar, at) => ({
          key: bar.key,
          cells: [
            <DetailedName key='name' name={bar.tick} detail={stateOf(bar)} />,
            ...(isKnown(bar)
              ? figuresOf(bar, {series, beside, at, currency}).map(({words}) => words)
              : ['No data']),
          ],
        }))}
      />
    );
  const money = (cents: number) => centsMoney(cents, currency);
  const follows = ({onClick, ...link}: ChartLink): ChartLink => ({
    ...link,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (!opensNewTab(event)) onFollow?.();
      onClick?.(event);
    },
  });
  const texts = bars.flatMap((bar) => (isKnown(bar) ? bar.values.map(money) : []));
  const isCounted = bars.some((bar) => isKnown(bar) && bar.transactions !== undefined);
  const usualText = usual && usual.cents !== null ? money(usual.cents) : undefined;
  return (
    <ReportTable
      caption={caption}
      names={{label: PERIODS[by].name, room: 'period'}}
      columns={[...series.map(({label}) => label), ...(isCounted ? ['Transactions'] : [])]}
      longest={longestOf([money(0), usualText ?? '', ...texts].map((text) => ({text})))}
      rows={[
        ...newestFirst(bars, (bar) => ({
          key: bar.key,
          name: bar.name,
          detail: stateOf(bar),
          cells: isKnown(bar)
            ? [
                ...bar.values.map((cents) => ({
                  text: money(cents),
                  link: bar.link && follows(bar.link),
                })),
                ...(isCounted ? [{text: (bar.transactions ?? 0).toLocaleString()}] : []),
              ]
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
