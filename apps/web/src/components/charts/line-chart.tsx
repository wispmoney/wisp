import {useCallback, useId, useRef} from 'react';

import {useWide} from '@/components/core/use-wide';
import {cn} from '@/utils/cn';

import {chartDates, dateShift, datesToTry} from './chart-dates';
import {GridLines, MissingPattern, PlotFrame} from './plot-frame';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import type {RowRoom} from './row-places';
import {useRowPlaces} from './use-row-places';
import {
  PLOT_HEIGHT,
  PLOT_WIDTH,
  type ZeroLine,
  indexScale,
  runsOf,
  shareFromLeft,
  shareFromTop,
  smoothPath,
  valueScale,
} from './value-scale';

export type LinePoint = {
  key: string;
  label: string;
  value: number | null;
  compared?: number | null;
  carriedOn?: boolean;
  isBlank?: boolean;
};

type LineChartProps = ReadingAreaProps & {
  points: LinePoint[];
  roomFor?: LinePoint[];
  currency: string;
  zero?: ZeroLine;
  running?: boolean;
  pageStep?: number;
};

const valuesOf = (points: LinePoint[]) =>
  points.flatMap(({value, compared}) => [value ?? [], compared ?? []].flat());

const AROUND = {
  x: -PLOT_WIDTH,
  width: 3 * PLOT_WIDTH,
  y: -PLOT_HEIGHT,
  height: 3 * PLOT_HEIGHT,
};

const isKnown = ({value}: LinePoint) => value !== null;

export function LineChart({
  points,
  roomFor = [],
  currency,
  zero = 'always',
  running = false,
  pageStep,
  ...reading
}: LineChartProps) {
  const ids = useId();
  const {ticks, base, y} = valueScale(valuesOf(points), {zero});
  const count = points.length;
  const x = indexScale(count);
  const known = runsOf(points, isKnown);
  const unknown =
    count === 0 ? [{from: 0, to: 0}] : runsOf(points, (point) => !isKnown(point) && !point.isBlank);
  const comparedRuns = runsOf(points, ({compared}) => compared != null);
  const pointsOf = (run: {from: number; to: number}, value: (point: LinePoint) => number) =>
    points
      .slice(run.from, run.to + 1)
      .map((point, offset) => ({index: run.from + offset, cents: value(point)}));
  const step = count === 0 ? 2 * PLOT_WIDTH : PLOT_WIDTH / Math.max(1, count - 1);
  const top = y(ticks[ticks.length - 1]);
  const bottom = y(ticks[0]);
  const carried = runsOf(points, ({carriedOn}) => carriedOn === true);
  const lastKnown = known.length > 0 ? known[known.length - 1].to : null;
  const unfinished =
    running && lastKnown !== null && !points[lastKnown].carriedOn ? lastKnown : null;

  const plot = (
    <>
      <svg
        aria-hidden
        viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
        preserveAspectRatio='none'
        className='absolute inset-0 size-full overflow-visible'
      >
        <defs>
          <linearGradient id={`${ids}-bloom`}>
            <stop stopColor='var(--color-bloom-start)' stopOpacity='.19' />
            <stop offset='.62' stopColor='var(--color-spending)' stopOpacity='.24' />
            <stop offset='1' stopColor='var(--color-bloom-glow)' stopOpacity='.19' />
          </linearGradient>
          <linearGradient id={`${ids}-wash`} x1='0' x2='0' y1='0' y2='1'>
            <stop stopColor='white' />
            <stop offset='1' stopColor='white' stopOpacity='.08' />
          </linearGradient>
          <mask id={`${ids}-veil`}>
            <rect width={PLOT_WIDTH} height={PLOT_HEIGHT} fill={`url(#${ids}-wash)`} />
          </mask>
          <MissingPattern id={`${ids}-hatch`} />
          <mask id={`${ids}-faint`} maskUnits='userSpaceOnUse' {...AROUND}>
            <rect {...AROUND} fill='white' />
            {carried.map(({from, to}) => (
              <rect
                key={from}
                {...AROUND}
                x={x(Math.max(0, from - 1))}
                width={to === count - 1 ? AROUND.width : x(to) - x(Math.max(0, from - 1))}
                fillOpacity='.6'
                data-chart-carried=''
              />
            ))}
          </mask>
        </defs>
        <GridLines ticks={ticks} y={y} />
        {unknown.map(({from, to}) => (
          <rect
            key={from}
            data-chart-missing=''
            x={Math.max(0, x(from) - step / 2)}
            width={Math.min(PLOT_WIDTH, x(to) + step / 2) - Math.max(0, x(from) - step / 2)}
            y={top}
            height={bottom - top}
            fill={`url(#${ids}-hatch)`}
          />
        ))}
        <g mask={carried.length > 0 ? `url(#${ids}-faint)` : undefined}>
          {known.map((run) => {
            const drawn = pointsOf(run, ({value}) => value!);
            const line = smoothPath(drawn, x, y);
            const [start, end] = [x(run.from), x(run.to)];
            const isAlone = drawn.length === 1;
            return (
              <g key={run.from}>
                {/* https://www.w3.org/TR/SVG2/pservers.html#LinearGradientElementGradientUnitsAttribute: a gradient sized to its shape paints nothing on a flat one. */}
                <linearGradient
                  id={`${ids}-ink-${run.from}`}
                  gradientUnits='userSpaceOnUse'
                  x1={start}
                  x2={end}
                >
                  <stop stopColor='var(--color-bloom-start)' />
                  <stop offset='.6' stopColor='var(--color-spending)' />
                  <stop offset='1' stopColor='var(--color-bloom-end)' />
                </linearGradient>
                <path
                  d={`${line} L${end} ${y(base)} L${start} ${y(base)} Z`}
                  fill={`url(#${ids}-bloom)`}
                  mask={`url(#${ids}-veil)`}
                />
                <path
                  d={isAlone ? `${line} h0.01` : line}
                  fill='none'
                  stroke={isAlone ? 'var(--color-spending)' : `url(#${ids}-ink-${run.from})`}
                  strokeWidth={isAlone ? 6 : 2.45}
                  strokeLinecap='round'
                  vectorEffect='non-scaling-stroke'
                  data-chart-line=''
                />
              </g>
            );
          })}
        </g>
        {comparedRuns.map((run) => (
          <path
            key={run.from}
            d={smoothPath(
              pointsOf(run, ({compared}) => compared!),
              x,
              y,
            )}
            fill='none'
            stroke='var(--color-usual)'
            strokeDasharray='4 4'
            strokeWidth='1.6'
            vectorEffect='non-scaling-stroke'
            data-testid='usual-line'
          />
        ))}
      </svg>
      {unfinished !== null && (
        <span
          aria-hidden
          data-chart-unfinished=''
          className='pointer-events-none absolute size-chart-end -translate-1/2 rounded-full border-2 border-spending bg-paper'
          style={{
            left: shareFromLeft(x(unfinished)),
            top: shareFromTop(y(points[unfinished].value!)),
          }}
        />
      )}
    </>
  );

  return (
    <PlotFrame
      ticks={ticks}
      y={y}
      roomFor={roomFor.length > 0 ? valueScale(valuesOf(roomFor), {zero}).ticks : undefined}
      currency={currency}
    >
      {count === 0 ? (
        <div role='img' aria-label={`${reading.label}, no data`} className='relative'>
          {plot}
        </div>
      ) : (
        <ReadingArea
          count={count}
          pageStep={pageStep}
          indexAt={(share) => Math.round(share * (count - 1))}
          {...reading}
        >
          {plot}
          <PointLabels points={points} />
          <Marker
            points={points}
            at={reading.at}
            y={y}
            base={base}
            unfinished={reading.at === unfinished}
          />
        </ReadingArea>
      )}
    </PlotFrame>
  );
}

function PointLabels({points}: {points: LinePoint[]}) {
  const wide = useWide();
  const row = useRef<HTMLDivElement>(null);
  const count = points.length;
  const most = wide ? 5 : 3;
  const tried = datesToTry(count, most);
  const place = useCallback((room: RowRoom) => chartDates(room, count, most), [count, most]);
  const {places: shown} = useRowPlaces(
    row,
    tried.map((index) => points[index].label).join(),
    place,
  );
  const x = indexScale(count);
  return (
    <div
      ref={row}
      aria-hidden
      data-chart-labels=''
      className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] h-[1lh] text-tick text-ink-quiet'
    >
      {tried.map((index) => (
        <span
          key={points[index].key}
          className={cn('absolute whitespace-nowrap', !shown.includes(index) && 'invisible')}
          style={{
            left: shareFromLeft(x(index)),
            translate: `${-100 * dateShift(index, count)}%`,
          }}
        >
          {points[index].label}
        </span>
      ))}
    </div>
  );
}

function Marker({
  points,
  at,
  y,
  base,
  unfinished,
}: {
  points: LinePoint[];
  at: number;
  y: (cents: number) => number;
  base: number;
  unfinished: boolean;
}) {
  const point: LinePoint | undefined = points[at];
  if (!point) return null;
  const left = shareFromLeft(indexScale(points.length)(at));
  const top = shareFromTop(y(point.value ?? base));
  return (
    <div aria-hidden className='pointer-events-none'>
      <span
        data-chart-guide=''
        className='absolute bottom-[2%] border-l border-dashed border-action'
        style={{left, top}}
      >
        {point.value !== null && (
          <span
            className={cn(
              'absolute size-chart-dot -translate-x-[55%] -translate-y-1/2 rounded-full border-2 border-paper bg-spending shadow-chart-dot',
              unfinished && 'border-spending bg-paper',
            )}
          />
        )}
      </span>
      <span
        data-chart-pin=''
        className='absolute flex min-h-pin -translate-x-1/2 -translate-y-[calc(100%+var(--spacing-pin-lift))] items-center rounded-pin border border-rule bg-paper px-2.25 py-1 text-pin whitespace-nowrap text-ink shadow-pin'
        style={{
          left: `clamp(var(--spacing-pin-edge), ${left}, 100% - var(--spacing-pin-edge))`,
          top,
        }}
      >
        {point.label}
      </span>
    </div>
  );
}
