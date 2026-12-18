import {differenceInCalendarDays, format} from 'date-fns';
import {type CSSProperties, useId, useLayoutEffect, useRef, useState} from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  DefaultZIndexes,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
  ZIndexLayer,
} from 'recharts';

import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import {axisFormatter, fittedTicks, spacedTicks} from '../utils/chart-axis';
import {parseCalendarDate} from '../utils/drill-links';
import {signOf, wholeCents} from '../utils/format';
import type {BalancePoint} from '../utils/history';
import {formatMoney, formatWholeMoney} from '../utils/money';
import {formatMonth} from '../utils/month';
import {Scrub} from './chart-scrub';
import {Bone} from './loading';
import {X_TICK, Y_GAP, Y_PLACEHOLDER, Y_TICK, useLabelWidth} from './use-label-width';

const TOP = 10;
const RIGHT = 12;
const X_HEIGHT = 30;
const X_PAD = 6;
const DAYS_LABELLED = 45;
const MONTHS_LABELLED = 24;
const POINTER = '[@media(hover:hover)_and_(pointer:fine)]:cursor-pointer';
const BALANCE_BOX =
  'relative flex min-h-72 flex-1 flex-col sm:min-h-80 @[60rem]:max-h-160 @[60rem]:min-h-48';

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function BalanceChart({
  points,
  unit,
  currency,
  onPick,
  knownThrough,
  onScrub,
  pinned,
  onPin,
  subject = 'Total balance',
  className,
}: {
  points: BalancePoint[];
  unit: 'month' | 'day';
  currency: string | null;
  onPick: (month: string, point: BalancePoint) => void;
  knownThrough?: {day: string; label: string};
  onScrub: (index: number | null) => void;
  pinned: number | null;
  onPin: (index: number | null) => void;
  subject?: string;
  className?: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const pointer = useRef('mouse');
  const lastKnown = points.map((point) => point.balance !== null).lastIndexOf(true);
  const running =
    lastKnown > 0 && !points[lastKnown].complete && points[lastKnown - 1].balance !== null
      ? lastKnown
      : -1;
  const unknownFrom = knownThrough ? points.findIndex((point) => point.end > knownThrough.day) : -1;
  const isUnknown = (index: number) => unknownFrom >= 0 && index >= unknownFrom;
  const split =
    unknownFrom >= 0 ? coveredPosition(points, unknownFrom, knownThrough!.day) : running - 1;
  let after: 'unknown' | 'running' | null = null;
  if (running > 0) after = 'running';
  if (unknownFrom >= 0) after = 'unknown';
  const data = points.map((point, index) => ({
    index,
    balance: point.balance === null ? null : point.balance / 100,
    point,
  }));
  const clipId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const known = points.flatMap((point) => (point.balance === null ? [] : [point.balance]));
  const ticks = fittedTicks(Math.min(...known), Math.max(...known));
  const compact = axisFormatter(currency);
  const short = ticks.map((value) => compact.format(value));
  const axis =
    new Set(short).size === short.length
      ? compact
      : {format: (value: number) => formatWholeMoney(value, currency)};
  const {width: labelWidth, measurer} = useLabelWidth(ticks.map((value) => axis.format(value)));
  const yWidth = labelWidth + Y_GAP;
  const n = data.length;
  const plotWidth = useWidth(plotRef) - yWidth - RIGHT - 2 * X_PAD;
  const xOf = (position: number) => yWidth + X_PAD + (position * plotWidth) / Math.max(1, n - 1);
  const splitX = after ? xOf(split) : 0;
  const clips = {
    '--settled-clip': `url(#${clipId}-settled)`,
    '--running-clip': `url(#${clipId}-running)`,
  } as CSSProperties;
  const candidates = xCandidates(unit, points);
  const {width: xLabelWidth, measurer: xMeasurer} = useLabelWidth(
    candidates.map(({label}) => label),
    X_TICK,
  );
  const xLabels = new Map(candidates.map(({index, label}) => [index, label]));
  const xPlaced = spacedTicks(
    candidates.map(({index}) => index),
    xOf,
    xLabelWidth,
    plotWidth + yWidth + RIGHT + 2 * X_PAD,
  );
  const xAnchors = new Map(xPlaced.map(({index, anchor}) => [index, anchor]));
  const first = known[0];
  const last = known[known.length - 1];
  const isolated = (index: number) =>
    points[index]?.balance != null &&
    points[index - 1]?.balance == null &&
    points[index + 1]?.balance == null;
  const label =
    first === undefined
      ? `${subject} at each ${unit} end.`
      : `${subject} at each ${unit} end, from ${wholeCents(first, currency)} to ${wholeCents(last, currency)}.`;
  const pointName = (point: BalancePoint) =>
    unit === 'day'
      ? format(parseCalendarDate(point.end), 'EEE d MMM yyyy')
      : formatMonth(point.month, 'MMMM yyyy');
  usePinRelease(pinned !== null, plotRef, () => onPin(null));
  const rowNote = (index: number) => {
    if (isUnknown(index) && knownThrough) return `, no data after ${knownThrough.label}`;
    return points[index].complete ? '' : ', so far';
  };
  const pinnedX = pinned === null ? 0 : xOf(pinned);
  return (
    <div
      ref={plotRef}
      style={clips}
      onPointerDownCapture={(event) => {
        pointer.current = event.pointerType;
        onPin(null);
      }}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape') onPin(null);
      }}
      className={cn(
        BALANCE_BOX,
        'isolate [&_.balance-running]:[clip-path:var(--running-clip)] [&_.balance-settled]:[clip-path:var(--settled-clip)]',
        className,
      )}
    >
      {measurer}
      {xMeasurer}
      {after && (
        <svg aria-hidden='true' className='absolute size-0'>
          <defs>
            <clipPath id={`${clipId}-settled`} clipPathUnits='userSpaceOnUse'>
              <rect x={0} y={0} width={Math.max(0, splitX)} height={100_000} />
            </clipPath>
            <clipPath id={`${clipId}-running`} clipPathUnits='userSpaceOnUse'>
              <rect x={splitX} y={0} width={100_000} height={100_000} />
            </clipPath>
          </defs>
        </svg>
      )}
      <ChartContainer
        className={cn('aspect-auto min-h-0 w-full flex-1', POINTER)}
        config={{balance: {color: 'var(--color-chart-primary)'}}}
        role='img'
        aria-label={label}
      >
        <ComposedChart
          data={data}
          margin={{left: 0, right: RIGHT, top: TOP, bottom: 0}}
          // Recharts sets its own cursor; the container's applies instead.
          style={{cursor: 'inherit'}}
          onClick={(_state, event) => {
            const plot = plotRef.current?.getBoundingClientRect();
            const {clientX} = event as unknown as MouseEvent;
            if (!plot || typeof clientX !== 'number') return;
            const x = clientX - plot.left - yWidth;
            const width = plot.width - yWidth - RIGHT;
            if (x < 0 || x > width) return;
            const index = nearestIndex(x, width, n);
            if (!data[index]) return;
            if (pointer.current === 'mouse') onPick(data[index].point.month, data[index].point);
            else onPin(index);
          }}
        >
          <CartesianGrid vertical={false} stroke='var(--color-border)' />
          <XAxis
            dataKey='index'
            type='number'
            domain={n > 1 ? [0, n - 1] : [-1, 1]}
            padding={{left: X_PAD, right: X_PAD}}
            ticks={xPlaced.map(({index}) => index)}
            // Only the ticks chosen above, all of them: Recharts' own thinning drops them unevenly.
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={({x, y, payload}: XAxisTickContentProps) => (
              <text
                x={x}
                y={y}
                dy='0.71em'
                textAnchor={xAnchors.get(Number(payload.value)) ?? 'middle'}
                className={cn(X_TICK, 'recharts-cartesian-axis-tick-value fill-muted-foreground')}
              >
                {xLabels.get(Number(payload.value))}
              </text>
            )}
          />
          <YAxis
            width={yWidth}
            tickLine={false}
            tickSize={0}
            tickMargin={Y_GAP}
            axisLine={false}
            domain={[ticks[0], ticks[ticks.length - 1]]}
            ticks={ticks}
            tick={{className: cn(Y_TICK, 'fill-muted-foreground')}}
            tickFormatter={(value: number) => axis.format(value)}
          />
          <Area
            dataKey='balance'
            type='monotone'
            stroke={after ? 'none' : 'var(--color-balance)'}
            strokeWidth={2}
            fill='none'
            isAnimationActive={false}
            dot={({cx, cy, index}) =>
              isolated(index) && cx != null && cy != null ? (
                <circle
                  key={index}
                  data-slot='lone-point'
                  cx={cx}
                  cy={cy}
                  r={3}
                  fill='var(--color-balance)'
                />
              ) : (
                <g key={index} />
              )
            }
            activeDot={{r: 4, fill: 'var(--color-balance)'}}
          />
          {after &&
            (['settled', 'running'] as const).map((part) => (
              <Area
                key={part}
                className={`balance-${part}`}
                dataKey='balance'
                type='monotone'
                stroke='var(--color-balance)'
                strokeWidth={2}
                strokeDasharray={part === 'running' ? '4 4' : undefined}
                strokeOpacity={part === 'running' && after === 'unknown' ? 0.4 : undefined}
                fill='none'
                isAnimationActive={false}
                dot={false}
                activeDot={false}
                tooltipType='none'
              />
            ))}
          <ChartTooltip
            cursor={<PointBand count={n} />}
            filterNull={false}
            content={({active, payload}) => {
              const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
              return <Scrub index={active && row ? row.index : null} onScrub={onScrub} />;
            }}
          />
        </ComposedChart>
      </ChartContainer>
      {pinned !== null && points[pinned] && (
        <div
          aria-hidden='true'
          data-testid='balance-pin'
          className='absolute -z-10 bg-accent'
          style={{
            top: TOP,
            bottom: X_HEIGHT,
            left: pinnedX - plotWidth / Math.max(1, n - 1) / 2,
            width: plotWidth / Math.max(1, n - 1),
          }}
        />
      )}
      {/* A div clips it: a table won't shrink. */}
      <div className='sr-only'>
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope='col'>{unit === 'day' ? 'Day' : 'Month'}</th>
              <th scope='col'>Balance</th>
              <th scope='col'>Change</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => {
              const before = points[index - 1]?.balance;
              const delta =
                point.balance !== null && before != null ? point.balance - before : null;
              return (
                <tr key={point.end}>
                  <th scope='row'>
                    {pointName(point)}
                    {rowNote(index)}
                  </th>
                  <td>{exact(point.balance, currency)}</td>
                  <td>{delta === null ? '—' : signedExact(delta, currency)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function coveredPosition(points: BalancePoint[], index: number, day: string) {
  if (index === 0) return 0;
  const from = parseCalendarDate(points[index - 1].end);
  const days = differenceInCalendarDays(parseCalendarDate(points[index].end), from);
  const into = differenceInCalendarDays(parseCalendarDate(day), from);
  return index - 1 + Math.min(1, Math.max(0, days > 0 ? into / days : 0));
}

function xCandidates(unit: 'month' | 'day', points: BalancePoint[]) {
  const all = points.map((point, index) => ({point, index}));
  if (unit === 'day') {
    if (points.length <= DAYS_LABELLED)
      return all.map(({point, index}) => ({
        index,
        label: format(parseCalendarDate(point.end), 'd MMM'),
      }));
    return all
      .filter(({point}) => point.end.endsWith('-01'))
      .map(({point, index}) => ({index, label: format(parseCalendarDate(point.end), 'MMM')}));
  }
  if (points.length > MONTHS_LABELLED)
    return all
      .filter(({point}) => point.month.endsWith('-01'))
      .map(({point, index}) => ({index, label: point.month.slice(0, 4)}));
  return all.map(({point, index}) => ({
    index,
    label: formatMonth(point.month, points.length > 12 ? 'MMM yy' : 'MMM'),
  }));
}

const exact = (cents: number | null, currency: string | null) =>
  cents === null ? '—' : formatMoney(cents / 100, currency);

const signedExact = (cents: number, currency: string | null) =>
  `${signOf(cents)}${formatMoney(Math.abs(cents) / 100, currency)}`;

function nearestIndex(x: number, width: number, count: number) {
  if (count <= 1) return 0;
  const step = (width - 2 * X_PAD) / (count - 1);
  return Math.min(count - 1, Math.max(0, Math.round((x - X_PAD) / step)));
}

export function BalanceChartSkeleton({className}: {className?: string}) {
  return (
    <div className={cn(BALANCE_BOX, className)}>
      <div
        data-slot='plot-placeholder'
        className='flex min-h-0 flex-1'
        style={{margin: `${TOP}px ${RIGHT}px ${X_HEIGHT}px ${Y_PLACEHOLDER}px`}}
      >
        <Bone className='flex-1 opacity-60' />
      </div>
    </div>
  );
}

function PointBand({
  count,
  points,
  left,
  top,
  width,
  height,
  className,
}: {
  count: number;
  points?: {x: number}[];
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  className?: string;
}) {
  const x = points?.[0]?.x;
  if (x === undefined || width === undefined || left === undefined) return null;
  const half = count > 1 ? (width - 2 * X_PAD) / (count - 1) / 2 : width / 2;
  const from = Math.max(left, x - half);
  const to = Math.min(left + width, x + half);
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.grid - 1}>
      <rect
        data-slot='point-band'
        className={className}
        x={from}
        y={top}
        width={to - from}
        height={height}
        fill='var(--color-accent)'
        stroke='none'
        pointerEvents='none'
      />
    </ZIndexLayer>
  );
}
