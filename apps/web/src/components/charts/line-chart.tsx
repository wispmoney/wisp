import {useId} from 'react';

import {cn} from '@/utils/cn';
import {onlyItem} from '@/utils/only-item';

import {ChartPin} from './chart-pin';
import {GridLines, MissingPattern, PlotFrame} from './plot-frame';
import {type LabelledPoint, PointLabels} from './point-labels';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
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

export type LinePoint = LabelledPoint & {
  value: number | null;
  compared?: number | null;
  carriedFrom?: string;
  isBlank?: boolean;
};

type LineChartProps = ReadingAreaProps & {
  points: LinePoint[];
  pointed: number | null;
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

function lastKnownOf(points: LinePoint[]) {
  for (const [index, {value, carriedFrom}] of [...points.entries()].reverse())
    if (value !== null) return {index, cents: value, carriedFrom};
  return null;
}

export function LineChart({
  points,
  pointed,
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
  const edgeOf = (outside: number, last: number) => {
    const beside = points[outside];
    if (!beside) return x(last) + (outside < last ? -step / 2 : step / 2);
    return isKnown(beside) ? x(outside) : (x(outside) + x(last)) / 2;
  };
  const top = y(Math.max(...ticks));
  const bottom = y(Math.min(...ticks));
  const carried = runsOf(points, ({carriedFrom}) => carriedFrom !== undefined);
  const shown = pointed ?? reading.at;
  const lastKnown = running ? lastKnownOf(points) : null;
  const unfinished = lastKnown?.carriedFrom ? null : lastKnown;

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
            x={Math.max(0, edgeOf(from - 1, from))}
            width={Math.min(PLOT_WIDTH, edgeOf(to + 1, to)) - Math.max(0, edgeOf(from - 1, from))}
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
            const alone = onlyItem(drawn);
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
                {alone && count > 1 && (
                  <line
                    x1={start}
                    x2={start + 0.01}
                    y1={y(alone.cents)}
                    y2={y(alone.cents)}
                    stroke='var(--color-paper)'
                    strokeWidth='14'
                    strokeLinecap='round'
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                <path
                  d={alone ? `${line} h0.01` : line}
                  fill='none'
                  stroke={alone ? 'var(--color-spending)' : `url(#${ids}-ink-${run.from})`}
                  strokeWidth={alone ? 6 : 2.45}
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
      {unfinished && (
        <span
          aria-hidden
          data-chart-unfinished=''
          className='pointer-events-none absolute size-chart-end -translate-1/2 rounded-full border-2 border-spending bg-paper'
          style={{
            left: shareFromLeft(x(unfinished.index)),
            top: shareFromTop(y(unfinished.cents)),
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
          endsBeforeLayer
          count={count}
          pageStep={pageStep}
          indexAt={(share) => Math.round(share * (count - 1))}
          {...reading}
        >
          {plot}
          <PointLabels points={points} />
          <Marker
            points={points}
            at={shown}
            y={y}
            base={base}
            unfinished={shown === unfinished?.index}
          />
        </ReadingArea>
      )}
    </PlotFrame>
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
      <ChartPin
        className='-translate-y-[calc(100%+var(--spacing-pin-lift))]'
        style={{
          left: `clamp(var(--spacing-pin-edge), ${left}, 100% - var(--spacing-pin-edge))`,
          top,
        }}
      >
        {point.carriedFrom ?? point.label}
      </ChartPin>
    </div>
  );
}
