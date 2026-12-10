import {differenceInCalendarDays, format} from 'date-fns';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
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

import {TextAction} from '@/components/shared/text-action';
import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {cn} from '@/utils/cn';

import {axisFormatter, fittedTicks, spacedTicks} from '../utils/chart-axis';
import {parseCalendarDate} from '../utils/drill-links';
import {signOf, signed, wholeCents} from '../utils/format';
import {formatMoney, formatWholeMoney} from '../utils/money';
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
/** Up to this many day points each may carry a date label; more are labelled by month. */
const DAYS_LABELLED = 45;
/** Up to this many month points each may carry a month label; more are labelled by year. */
const MONTHS_LABELLED = 24;
/** With a mouse, a point shows a pointer, since a click opens its month. */
const POINTER = '[@media(hover:hover)_and_(pointer:fine)]:cursor-pointer';
/**
 * The line's box. Beside the details it fills their height (12rem to 40rem), so neither column leaves a gap below
 * it; stacked, it keeps a fixed height.
 */
const BALANCE_BOX =
  'relative flex min-h-72 flex-1 flex-col sm:min-h-80 @[60rem]:max-h-160 @[60rem]:min-h-48';
const Y_TICK = 'numeric text-caption';
const X_TICK = 'text-caption';

/**
 * The width of the widest of `labels` set in an axis' type: the y axis takes only that room, and the x axis spaces its
 * labels by it. Measured before paint, and again if the font loads later.
 */
function useLabelWidth(labels: string[], type = Y_TICK) {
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
        type,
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
  openLabel,
  knownThrough,
  onScrub,
  pinned: pinnedPoint,
  onPin,
  subject = 'Total balance',
  className,
}: {
  points: BalancePoint[];
  unit: 'month' | 'day';
  currency: string | null;
  onPick: (month: string, point: BalancePoint) => void;
  /** The action that opens a tapped point, in its readout. Without it, the point's month names it. */
  openLabel?: string;
  /**
   * The last day the line's data covers, and that day as the readout names it. Past it the line only carries the last
   * known balance forward, so it is drawn faint and its points say so.
   */
  knownThrough?: {day: string; label: string};
  /**
   * Hands the point under the pointer or finger to the caller to show (a headline), null once it leaves, in place of
   * the readout beside the line.
   */
  onScrub?: (index: number | null) => void;
  /** The point a tap pinned, for a caller that shows it and its action itself; with `onPin`. */
  pinned?: number | null;
  onPin?: (index: number | null) => void;
  /** What the line is the balance of, as its description names it. */
  subject?: string;
  /** Overrides the box's height. */
  className?: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const pointer = useRef('mouse');
  const [ownPin, setOwnPin] = useState<number | null>(null);
  const pinned = onPin ? (pinnedPoint ?? null) : ownPin;
  const setPinned = onPin ?? setOwnPin;
  // A running period's balance can still move, so the stretch into it is drawn dashed.
  const lastKnown = points.map((point) => point.balance !== null).lastIndexOf(true);
  const running =
    lastKnown > 0 && !points[lastKnown].complete && points[lastKnown - 1].balance !== null
      ? lastKnown
      : -1;
  const unknownFrom = knownThrough ? points.findIndex((point) => point.end > knownThrough.day) : -1;
  const isUnknown = (index: number) => unknownFrom >= 0 && index >= unknownFrom;
  // Where the line stops being settled, in points from the first: at the last covered day, else the running period.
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
  // A ruler fitted close around a high balance steps less than compact amounts show (€12K twice): then in full.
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
  // One curve through every point, cut where it stops being settled: solid before, dashed after.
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
  // A balance with no known neighbour has no stretch of line, so it is drawn as a dot.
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
  // A month's name alone says which one opens, unless the span holds that month in two years.
  const ambiguous = (month: string) =>
    points.filter((point) => point.month !== month && point.month.slice(5) === month.slice(5))
      .length > 0;
  const monthName = (month: string) => formatMonth(month, ambiguous(month) ? 'MMMM yyyy' : 'MMMM');
  const readout = (index: number, action: ReactNode) => {
    const point = points[index];
    const unknown = isUnknown(index);
    const before = points[index - 1]?.balance;
    const change =
      unit === 'day' && !unknown && point.balance !== null && before != null
        ? point.balance - before
        : null;
    return (
      <Readout>
        <ReadoutTitle note={point.complete || unknown ? undefined : 'so far'}>
          {unit === 'day'
            ? format(parseCalendarDate(point.end), 'EEE d MMM')
            : formatMonth(point.month, 'MMMM yyyy')}
        </ReadoutTitle>
        <ReadoutRow label='Balance' value={wholeCents(point.balance, currency)} strong />
        {unknown && knownThrough && (
          <p className='whitespace-nowrap text-muted-foreground'>
            No data after {knownThrough.label}
          </p>
        )}
        {point.kept !== undefined && !unknown && (
          <ReadoutRow label='Kept' value={signed(point.kept, currency)} />
        )}
        {change !== null && <ReadoutRow label='Change' value={signed(change, currency)} />}
        {action}
      </Readout>
    );
  };
  useEffect(() => {
    if (pinned === null) return;
    // On a click, not a press: the caller's action for the pin may sit outside the chart, and must stay to be clicked.
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Node && plotRef.current?.contains(event.target)) return;
      setPinned(null);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [pinned, setPinned]);
  const rowNote = (index: number) => {
    if (isUnknown(index) && knownThrough) return `, no data after ${knownThrough.label}`;
    return points[index].complete ? '' : ', so far';
  };
  const width = plotWidth + yWidth + RIGHT + 2 * X_PAD;
  const pinnedX = pinned === null ? 0 : xOf(pinned);
  return (
    <div
      ref={plotRef}
      style={clips}
      onPointerDownCapture={(event) => {
        pointer.current = event.pointerType;
        // A tap elsewhere on the chart shows that point instead; a hold or a drag inspects without one.
        if (!readoutRef.current?.contains(event.target as Node)) setPinned(null);
      }}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape') setPinned(null);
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
            // From where the click landed, not the tooltip: a tap or click without a hover first has no active point.
            const plot = plotRef.current?.getBoundingClientRect();
            const {clientX} = event as unknown as MouseEvent;
            if (!plot || typeof clientX !== 'number') return;
            // Over the axis labels or the right margin, outside the plot, a click opens nothing.
            const x = clientX - plot.left - yWidth;
            const width = plot.width - yWidth - RIGHT;
            if (x < 0 || x > width) return;
            const index = nearestIndex(x, width, n);
            if (!data[index]) return;
            // A finger can't hover, so a tap shows the point's readout, and its action opens the month.
            if (pointer.current === 'mouse') onPick(data[index].point.month, data[index].point);
            else setPinned(index);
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
            // A month without a balance still reads out what was kept.
            filterNull={false}
            content={({active, payload}) => {
              const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
              if (onScrub)
                return <Scrub index={active && row ? row.index : null} onScrub={onScrub} />;
              if (!active || !row || pinned !== null) return null;
              // The point's slot is what opens its month; this only says so.
              return readout(
                row.index,
                <p className='whitespace-nowrap text-muted-foreground'>
                  Open {monthName(row.point.month)} ›
                </p>,
              );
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
      {pinned !== null && points[pinned] && !onScrub && (
        <div
          ref={readoutRef}
          data-testid='balance-readout'
          className='absolute top-0 z-10'
          style={
            pinnedX < width / 2
              ? {left: Math.max(0, pinnedX + 8)}
              : {right: Math.max(0, width - pinnedX + 8)}
          }
        >
          {readout(
            pinned,
            <TextAction
              className='-mx-2 -mb-1'
              onClick={() => onPick(points[pinned].month, points[pinned])}
            >
              {openLabel ?? `Open ${monthName(points[pinned].month)}`}
            </TextAction>,
          )}
        </div>
      )}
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

/**
 * Where `day` falls on the line, in points from the first: between the point before `index` and the one at it, as far
 * as its days into that stretch.
 */
function coveredPosition(points: BalancePoint[], index: number, day: string) {
  if (index === 0) return 0;
  const from = parseCalendarDate(points[index - 1].end);
  const days = differenceInCalendarDays(parseCalendarDate(points[index].end), from);
  const into = differenceInCalendarDays(parseCalendarDate(day), from);
  return index - 1 + Math.min(1, Math.max(0, days > 0 ? into / days : 0));
}

/** Reports the point the readout would show, and null once none is: on change, and when the readout goes. */
function Scrub({index, onScrub}: {index: number | null; onScrub: (index: number | null) => void}) {
  const report = useRef(onScrub);
  useLayoutEffect(() => {
    report.current = onScrub;
  });
  useEffect(() => report.current(index), [index]);
  useEffect(() => () => report.current(null), []);
  return null;
}

/**
 * The points that may carry an x label, with their labels. Over more than about six weeks of days, the 1st of each
 * month; over more than two years of months, each January as its year; otherwise every point.
 */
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
