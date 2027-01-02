import {useId, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {onlyItem} from '@/utils/only-item';

import {ChartPin} from './chart-pin';
import {type Box, endLabelBox, isClearOf} from './end-label';
import {GridLines, MissingPattern, PlotFrame} from './plot-frame';
import {type LabelledPoint, PointLabels} from './point-labels';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import {
  PLOT_HEIGHT,
  PLOT_WIDTH,
  type Point,
  type ZeroLine,
  heightsBetween,
  placeScale,
  runsOf,
  shareFromLeft,
  shareFromTop,
  smoothPath,
  valueScale,
} from './value-scale';

export type LinePoint = LabelledPoint & {
  value: number | null;
  compared?: number | null;
  place?: number;
  isCarried?: boolean;
  isBlank?: boolean;
  isAhead?: boolean;
};

export type ComparedEnd = {shown: string; spoken: string};

type LineChartProps = ReadingAreaProps & {
  points: LinePoint[];
  pointed: number | null;
  roomFor?: LinePoint[];
  currency: string;
  zero?: ZeroLine;
  running?: boolean;
  pageStep?: number;
  comparedEnd?: ComparedEnd;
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
  pointed,
  roomFor = [],
  currency,
  zero = 'always',
  running = false,
  pageStep,
  comparedEnd,
  ...reading
}: LineChartProps) {
  const ids = useId();
  const {ticks, base, y} = valueScale(valuesOf(points), {zero});
  const count = points.length;
  const readable = points.filter(({isAhead}) => !isAhead).length;
  const {x, indexAt} = placeScale(
    points.map(({place}, index) => place ?? index),
    readable,
  );
  const known = runsOf(points, isKnown);
  const unknown =
    count === 0
      ? [{from: 0, to: 0}]
      : runsOf(points, (point) => !isKnown(point) && !point.isBlank && !point.isAhead);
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
  const carried = runsOf(points, ({isCarried}) => Boolean(isCarried));
  const indexBefore = (from: number, keep: (point: LinePoint) => boolean) =>
    points
      .slice(0, from + 1)
      .map(keep)
      .lastIndexOf(true);
  const marked = indexBefore(pointed ?? reading.at, ({isCarried}) => !isCarried);
  const newest = indexBefore(count, (point) => isKnown(point) && !point.isCarried);
  const newestCents = points[newest]?.value ?? null;
  const unfinished = running && newestCents !== null ? {index: newest, cents: newestCents} : null;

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
          count={readable}
          pageStep={pageStep}
          indexAt={indexAt}
          description={comparedEnd?.spoken}
          {...reading}
        >
          {plot}
          <PointLabels points={points.filter(({place = 0}) => Number.isInteger(place))} />
          <Marker
            points={points}
            at={marked}
            x={x}
            y={y}
            base={base}
            rest={newest}
            ticks={ticks}
            comparedEnd={comparedEnd?.shown}
            unfinished={marked === unfinished?.index}
            lines={known.map((run) => pointsOf(run, ({value}) => value!))}
            comparedLines={comparedRuns.map((run) => pointsOf(run, ({compared}) => compared!))}
          />
        </ReadingArea>
      )}
    </PlotFrame>
  );
}

const PIN_CLEAR = 4;
const DOT_REACH = 8;

type Measured = {
  plot: {width: number; height: number};
  pin: {width: number; height: number; edge: number; lift: number};
  end: {width: number; height: number} | undefined;
};

const sizeOf = ({offsetWidth: width, offsetHeight: height}: HTMLElement) => ({width, height});

function useMarkerSizes(key: string) {
  const pin = useRef<HTMLSpanElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [sizes, setSizes] = useState<Measured>();
  useLayoutEffect(() => {
    const {current} = pin;
    const plot = current?.offsetParent;
    if (!current || !plot) return;
    const style = getComputedStyle(current);
    const lengthOf = (name: string) => parseFloat(style.getPropertyValue(name));
    const measure = () =>
      setSizes({
        plot: {width: plot.clientWidth, height: plot.clientHeight},
        pin: {
          ...sizeOf(current),
          edge: lengthOf('--spacing-pin-edge'),
          lift: lengthOf('--spacing-pin-lift'),
        },
        end: end.current ? sizeOf(end.current) : undefined,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(plot);
    if (end.current) observer.observe(end.current);
    measure();
    return () => observer.disconnect();
  }, [key]);
  return {pin, end, sizes};
}

function Marker({
  points,
  at,
  rest,
  x,
  y,
  base,
  ticks,
  unfinished,
  lines,
  comparedLines,
  comparedEnd,
}: {
  points: LinePoint[];
  at: number;
  rest: number;
  x: (index: number) => number;
  y: (cents: number) => number;
  base: number;
  ticks: readonly number[];
  unfinished: boolean;
  lines: Point[][];
  comparedLines: Point[][];
  comparedEnd: string | undefined;
}) {
  const point: LinePoint | undefined = points[at];
  const label = point?.label ?? '';
  const {pin, end, sizes} = useMarkerSizes(`${x(at)} ${label} ${comparedEnd}`);
  if (!point) return null;
  const left = shareFromLeft(x(at));
  const top = shareFromTop(y(point.value ?? base));

  const placesOn = ({plot, pin}: Measured) => {
    const across = (place: number) => (place * plot.width) / PLOT_WIDTH;
    const down = (height: number) => (height * plot.height) / PLOT_HEIGHT;
    const heightsIn = (all: Point[][]) => (from: number, to: number) => {
      const span = [(from * PLOT_WIDTH) / plot.width, (to * PLOT_WIDTH) / plot.width] as const;
      return all.map((drawn) => heightsBetween(drawn, span, x, y).map(down));
    };
    const heightsOver = heightsIn([...lines, ...comparedLines]);
    const othersOver = heightsIn(lines);
    const comparedOver = (from: number, to: number) => heightsIn(comparedLines)(from, to).flat();
    const markerAt = (index: number) => {
      const middle = across(x(index));
      const center = Math.max(pin.edge, Math.min(middle, plot.width - pin.edge));
      const half = pin.width / 2;
      const line = Math.min(
        ...heightsOver(center - half - PIN_CLEAR, center + half + PIN_CLEAR).flat(),
      );
      const dot = down(y(points[index]?.value ?? base));
      const bottom = Math.min(dot, line + pin.lift - PIN_CLEAR) - pin.lift;
      const boxes: Box[] = [
        {left: center - half, right: center + half, top: bottom - pin.height, bottom},
        {
          left: middle - DOT_REACH,
          right: middle + DOT_REACH,
          top: dot - DOT_REACH,
          bottom: dot + DOT_REACH,
        },
        {left: middle, right: middle, top: dot, bottom: plot.height},
      ];
      return {line, boxes};
    };
    return {down, othersOver, comparedOver, markerAt};
  };

  const places = sizes && placesOn(sizes);
  const marker = places?.markerAt(at);
  const aboveLine =
    marker && Number.isFinite(marker.line)
      ? `min(${top}, ${marker.line}px + var(--spacing-pin-lift) - ${PIN_CLEAR}px)`
      : top;
  const lastCompared = points[points.length - 1]?.compared;
  const endBox =
    places && sizes?.end && lastCompared != null
      ? endLabelBox({
          plot: sizes.plot,
          label: sizes.end,
          end: places.down(y(lastCompared)),
          ticks: ticks.map((tick) => places.down(y(tick))),
          comparedOver: places.comparedOver,
          othersOver: places.othersOver,
          marker: places.markerAt(rest).boxes,
        })
      : undefined;
  const isEndClear = endBox && marker && isClearOf(endBox, marker.boxes);
  return (
    <div aria-hidden className='pointer-events-none'>
      {comparedEnd && (
        <span
          ref={end}
          data-chart-compared-end=''
          className={cn(
            'absolute text-tick whitespace-nowrap text-ink-quiet tabular-nums',
            !isEndClear && 'invisible',
          )}
          style={endBox ? {left: endBox.left, top: endBox.top} : {right: 0}}
        >
          {comparedEnd}
        </span>
      )}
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
        ref={pin}
        className='-translate-y-[calc(100%+var(--spacing-pin-lift))]'
        style={{
          left: `clamp(var(--spacing-pin-edge), ${left}, 100% - var(--spacing-pin-edge))`,
          top: aboveLine,
        }}
      >
        {label}
      </ChartPin>
    </div>
  );
}
