import {format} from 'date-fns';
import {type ReactNode, useLayoutEffect, useRef, useState} from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  DefaultZIndexes,
  XAxis,
  YAxis,
  ZIndexLayer,
} from 'recharts';

import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {cn} from '@/utils/cn';

import {axisFormatter, axisTicks} from '../utils/chart-axis';
import {parseCalendarDate} from '../utils/drill-links';
import {signOf, signed, wholeCents} from '../utils/format';
import {formatMoney} from '../utils/money';
import {formatMonth} from '../utils/month';
import type {BalancePoint} from '../utils/overview';
import {Readout, ReadoutRow, ReadoutTitle} from './data-tip';
import {Bone} from './loading';

/** The plot's insets, which the loading placeholder keeps too. */
const TOP = 10;
const RIGHT = 12;
const X_HEIGHT = 30;
const Y_GAP = 6;
/** The y axis' room before its labels are measured: about what `€32K` takes. */
const Y_PLACEHOLDER = 34;
/** From each end of the plot to the first and last point: room for the end dot, and to hover the end points. */
const X_PAD = 6;
/** The room a month label takes on the x axis with the gap to the next: `Sep`, or `Sep 25` past 14 months. */
const X_LABEL = {short: 40, long: 56};
/** With a mouse, a point shows a pointer, since a click opens its month. */
const POINTER = '[@media(hover:hover)_and_(pointer:fine)]:cursor-pointer';
/**
 * The line's box. Beside the details it fills their height (12rem to 40rem), so neither column leaves a gap below
 * it; stacked, it keeps a fixed height.
 */
const BALANCE_BOX =
  'relative flex min-h-72 flex-1 flex-col sm:min-h-80 @[60rem]:max-h-160 @[60rem]:min-h-48';
const Y_TICK = 'numeric text-caption';

/**
 * The width of the widest of `labels` set in the y axis' type, so the axis takes only that room. Measured before
 * paint, and again if the font loads later.
 */
function useLabelWidth(labels: string[]) {
  const ref = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(Y_PLACEHOLDER - Y_GAP);
  const key = labels.join('|');
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.ceil(element.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [key]);
  const measurer = (
    <span
      ref={ref}
      aria-hidden='true'
      className={cn(
        Y_TICK,
        'pointer-events-none invisible absolute top-0 left-0 flex w-max flex-col',
      )}
    >
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </span>
  );
  return {width, measurer};
}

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
  className,
}: {
  points: BalancePoint[];
  unit: 'month' | 'day';
  currency: string | null;
  onPick: (month: string) => void;
  /** Overrides the box's height. */
  className?: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const axis = axisFormatter(currency);
  // A running period's balance can still move, so the stretch into it is drawn dashed.
  const lastKnown = points.map((point) => point.balance !== null).lastIndexOf(true);
  const running =
    lastKnown > 0 && !points[lastKnown].complete && points[lastKnown - 1].balance !== null
      ? lastKnown
      : -1;
  const data = points.map((point, index) => {
    const balance = point.balance === null ? null : point.balance / 100;
    return {
      index,
      balance,
      settled: index === running ? null : balance,
      running: running > 0 && (index === running || index === running - 1) ? balance : null,
      point,
    };
  });
  const known = points.flatMap((point) => (point.balance === null ? [] : [point.balance]));
  const ticks = axisTicks(Math.min(0, ...known), Math.max(0, ...known));
  const {width: labelWidth, measurer} = useLabelWidth(ticks.map((value) => axis.format(value)));
  const yWidth = labelWidth + Y_GAP;
  const n = data.length;
  const plotWidth = useWidth(plotRef) - yWidth - RIGHT - 2 * X_PAD;
  // Days about weekly, months as often as their labels fit, ending at the latest; long spans mark each year.
  const every = tickEvery(unit, n, plotWidth);
  const xTicks = data
    .filter((d) =>
      unit === 'month' && n > 40
        ? d.point.month.endsWith('-01')
        : d.index % every === (n - 1) % every,
    )
    .map((d) => d.index);
  const first = known[0];
  const last = known[known.length - 1];
  // A balance with no known neighbour has no stretch of line, so it is drawn as a dot.
  const isolated = (index: number) =>
    points[index]?.balance != null &&
    points[index - 1]?.balance == null &&
    points[index + 1]?.balance == null;
  const label =
    first === undefined
      ? `Total balance at each ${unit} end.`
      : `Total balance at each ${unit} end, from ${wholeCents(first, currency)} to ${wholeCents(last, currency)}.`;
  const pointName = (point: BalancePoint) =>
    unit === 'day'
      ? format(parseCalendarDate(point.end), 'EEE d MMM yyyy')
      : formatMonth(point.month, 'MMMM yyyy');
  // A month's name alone says which one opens, unless the span holds that month in two years.
  const ambiguous = (month: string) =>
    points.filter((point) => point.month !== month && point.month.slice(5) === month.slice(5))
      .length > 0;
  return (
    <div ref={plotRef} className={cn(BALANCE_BOX, className)}>
      {measurer}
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
            // From where the click landed, not the tooltip: a tap or click without a hover first has no active point.
            const plot = plotRef.current?.getBoundingClientRect();
            const {clientX} = event as unknown as MouseEvent;
            if (!plot || typeof clientX !== 'number') return;
            // Over the axis labels or the right margin, outside the plot, a click opens nothing.
            const x = clientX - plot.left - yWidth;
            const width = plot.width - yWidth - RIGHT;
            if (x < 0 || x > width) return;
            const index = nearestIndex(x, width, n);
            if (data[index]) onPick(data[index].point.month);
          }}
        >
          <CartesianGrid vertical={false} stroke='var(--color-border)' />
          <XAxis
            dataKey='index'
            type='number'
            domain={n > 1 ? [0, n - 1] : [-1, 1]}
            padding={{left: X_PAD, right: X_PAD}}
            ticks={xTicks}
            // Only the ticks chosen above, all of them: Recharts' own thinning drops them unevenly.
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={{className: 'text-caption fill-muted-foreground'}}
            tickFormatter={(index: number) => {
              const point = data[index]?.point;
              if (!point) return '';
              if (unit === 'day') return format(parseCalendarDate(point.end), 'd MMM');
              return n > 40
                ? point.month.slice(0, 4)
                : formatMonth(point.month, n > 14 ? 'MMM yy' : 'MMM');
            }}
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
            dataKey='settled'
            type='monotone'
            stroke='var(--color-balance)'
            strokeWidth={2}
            fill='var(--color-balance)'
            fillOpacity={0.08}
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
            activeDot={{r: 4}}
          />
          {running > 0 && (
            <Area
              dataKey='running'
              type='monotone'
              stroke='var(--color-balance)'
              strokeWidth={2}
              strokeDasharray='4 4'
              fill='var(--color-balance)'
              fillOpacity={0.08}
              isAnimationActive={false}
              dot={false}
              activeDot={{r: 4}}
            />
          )}
          <ChartTooltip
            cursor={<PointBand count={n} />}
            // A month without a balance still reads out what was kept.
            filterNull={false}
            content={({active, payload}) => {
              const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
              if (!active || !row) return null;
              const point = row.point;
              const before = data[row.index - 1]?.point.balance;
              const change =
                unit === 'day' && point.balance !== null && before != null
                  ? point.balance - before
                  : null;
              return (
                <Readout>
                  <ReadoutTitle note={point.complete ? undefined : 'so far'}>
                    {unit === 'day'
                      ? format(parseCalendarDate(point.end), 'EEE d MMM')
                      : formatMonth(point.month, 'MMMM yyyy')}
                  </ReadoutTitle>
                  <ReadoutRow label='Balance' value={wholeCents(point.balance, currency)} strong />
                  {point.kept !== undefined && (
                    <ReadoutRow label='Kept' value={signed(point.kept, currency)} />
                  )}
                  {change !== null && (
                    <ReadoutRow label='Change' value={signed(change, currency)} />
                  )}
                  {/* The point's slot is what opens its month; this only says so. */}
                  <p className='whitespace-nowrap text-muted-foreground'>
                    Open {formatMonth(point.month, ambiguous(point.month) ? 'MMMM yyyy' : 'MMMM')} ›
                  </p>
                </Readout>
              );
            }}
          />
        </ComposedChart>
      </ChartContainer>
      {/* The exact values the line draws, for a screen reader. A div clips it: a table won't shrink. */}
      <div className='sr-only'>
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope='col'>{unit === 'day' ? 'Day' : 'Month'}</th>
              <th scope='col'>Balance</th>
              <th scope='col'>{unit === 'day' ? 'Change' : 'Kept'}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => {
              const before = points[index - 1]?.balance;
              const delta = pointChange(unit, point, before);
              return (
                <tr key={point.end}>
                  <th scope='row'>
                    {pointName(point)}
                    {point.complete ? '' : ', so far'}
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

function tickEvery(unit: 'month' | 'day', count: number, plotWidth: number) {
  if (unit === 'day') return 7;
  const step = count > 1 && plotWidth > 0 ? plotWidth / (count - 1) : Infinity;
  const room = count > 14 ? X_LABEL.long : X_LABEL.short;
  return [1, 2, 3, 4, 6].find((every) => every * step >= room) ?? 12;
}

function pointChange(
  unit: 'month' | 'day',
  point: BalancePoint,
  before: number | null | undefined,
) {
  if (unit === 'day') {
    if (point.balance !== null && before != null) return point.balance - before;
    return null;
  }
  return point.kept ?? null;
}

const exact = (cents: number | null, currency: string | null) =>
  cents === null ? '—' : formatMoney(cents / 100, currency);

const signedExact = (cents: number, currency: string | null) =>
  `${signOf(cents)}${formatMoney(Math.abs(cents) / 100, currency)}`;

/**
 * The point nearest to `x` px into a plot `width` px wide holding `count` points, which sit {@link X_PAD} in from
 * either end; each point owns the stretch closer to it than to its neighbours, out to the plot's edges.
 */
function nearestIndex(x: number, width: number, count: number) {
  if (count <= 1) return 0;
  const step = (width - 2 * X_PAD) / (count - 1);
  return Math.min(count - 1, Math.max(0, Math.round((x - X_PAD) / step)));
}

export function BalanceChartSkeleton({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(BALANCE_BOX, className)}>
      <div
        data-slot='plot-placeholder'
        className='flex min-h-0 flex-1'
        style={{margin: `${TOP}px ${RIGHT}px ${X_HEIGHT}px ${Y_PLACEHOLDER}px`}}
      >
        {children ?? <Bone className='flex-1 opacity-60' />}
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
