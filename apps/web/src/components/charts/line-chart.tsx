import {useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';

import {ChartPin} from './chart-pin';
import {LineDrawing} from './line-drawing';
import {PlotFrame} from './plot-frame';
import {type LabelledPoint, PointLabels} from './point-labels';
import {ReadingArea, type ReadingAreaProps} from './reading-area';
import {
  PLOT_WIDTH,
  type Point,
  type ZeroLine,
  highestBetween,
  placeScale,
  runsOf,
  shareFromLeft,
  shareFromTop,
  valueScale,
} from './value-scale';

export type LinePoint = LabelledPoint & {
  value: number | null;
  compared?: number | null;
  place?: number;
  isCarried?: boolean;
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

const isKnown = ({value}: LinePoint) => value !== null;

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
  const {ticks, base, y} = valueScale(valuesOf(points), {zero});
  const count = points.length;
  const {x, indexAt} = placeScale(points.map(({place}, index) => place ?? index));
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
    <LineDrawing
      scale={{ticks, base, x, y}}
      count={count}
      known={known.map((run) => pointsOf(run, ({value}) => value!))}
      compared={comparedRuns.map((run) => pointsOf(run, ({compared}) => compared!))}
      missing={unknown.map(({from, to}) => [
        Math.max(0, edgeOf(from - 1, from)),
        Math.min(PLOT_WIDTH, edgeOf(to + 1, to)),
      ])}
      carried={runsOf(points, ({isCarried}) => Boolean(isCarried))}
      unfinished={unfinished}
    />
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
          indexAt={indexAt}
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
            unfinished={marked === unfinished?.index}
            lines={[
              ...known.map((run) => pointsOf(run, ({value}) => value!)),
              ...comparedRuns.map((run) => pointsOf(run, ({compared}) => compared!)),
            ]}
          />
        </ReadingArea>
      )}
    </PlotFrame>
  );
}

const PIN_CLEAR = 4;

function usePinSpan(left: string, label: string) {
  const pin = useRef<HTMLSpanElement>(null);
  const [span, setSpan] = useState<readonly [number, number]>();
  useLayoutEffect(() => {
    const {current} = pin;
    const plot = current?.offsetParent;
    if (!current || !plot) return;
    const measure = () => {
      const half = current.offsetWidth / 2 + PIN_CLEAR;
      const inPlot = (place: number) => (PLOT_WIDTH * place) / plot.clientWidth;
      setSpan([inPlot(current.offsetLeft - half), inPlot(current.offsetLeft + half)]);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(plot);
    measure();
    return () => observer.disconnect();
  }, [left, label]);
  return {pin, span};
}

function Marker({
  points,
  at,
  x,
  y,
  base,
  unfinished,
  lines,
}: {
  points: LinePoint[];
  at: number;
  x: (index: number) => number;
  y: (cents: number) => number;
  base: number;
  unfinished: boolean;
  lines: Point[][];
}) {
  const point: LinePoint | undefined = points[at];
  const left = shareFromLeft(x(at));
  const label = point?.label ?? '';
  const {pin, span} = usePinSpan(left, label);
  if (!point) return null;
  const top = shareFromTop(y(point.value ?? base));
  const line = span && Math.min(...lines.map((drawn) => highestBetween(drawn, span, x, y)));
  const aboveLine =
    line !== undefined && Number.isFinite(line)
      ? `min(${top}, ${shareFromTop(line)} + var(--spacing-pin-lift) - ${PIN_CLEAR}px)`
      : top;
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
