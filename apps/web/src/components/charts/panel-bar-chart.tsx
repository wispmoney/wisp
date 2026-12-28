import {type ReactNode, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
} from 'recharts';

import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {useWidth} from '@/hooks/use-width';
import {cn} from '@/utils/cn';
import {formatCompactCount} from '@/utils/count';
import {formatAxisMoney} from '@/utils/money';

import {axisTicks} from './chart-axis';
import {Scrub} from './chart-scrub';
import {PANEL_CHART_HEIGHTS, type PanelChartSize} from './panel-chart-heights';
import {X_TICK, Y_GAP, Y_TICK, useLabelWidth} from './use-label-width';

const TONES = {out: 'var(--color-chart-primary)', in: 'var(--color-chart-in)'} as const;

const FADED = 0.7;
const RIGHT = 4;
const TICK_GAP = 16;

export type PanelBarSeries = {
  key: string;
  tone: keyof typeof TONES;
  outlined?: boolean;
};

const OUTLINED_FILL = 0.2;

export type PanelChartNote = {when: string; amount?: string; detail?: string; icon?: ReactNode};

export function PanelChartTitle({
  id,
  title,
  as: Heading = 'h3',
  note,
  children,
}: {
  id?: string;
  title: string;
  as?: 'h2' | 'h3';
  note: PanelChartNote | null | undefined;
  children?: ReactNode;
}) {
  const amountFirst = !!note?.amount;
  const line = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLParagraphElement>(null);
  const [iconDroppedFor, setIconDroppedFor] = useState<string | null>(null);
  const [lineSize, setLineSize] = useState('');
  if (!note && iconDroppedFor !== null) setIconDroppedFor(null);
  useEffect(() => {
    const element = line.current;
    if (!element) return;
    const shown = readout.current!;
    const observer = new ResizeObserver(() => {
      setLineSize(`${element.clientWidth}x${shown.clientHeight}`);
      setIconDroppedFor(null);
    });
    observer.observe(element);
    observer.observe(shown);
    return () => observer.disconnect();
  }, []);
  const noteKey = note ? [note.when, note.amount, note.detail].join('|') : null;
  const showIcon = !!note?.icon && iconDroppedFor !== noteKey;
  useLayoutEffect(() => {
    const shown = readout.current;
    if (!showIcon || !shown || !note) return;
    if ([shown, ...shown.children].some((part) => part.scrollWidth > part.clientWidth))
      setIconDroppedFor(noteKey);
  }, [note, noteKey, showIcon, lineSize]);
  return (
    <div ref={line} className='flex min-h-7 min-w-0 items-center gap-3'>
      <Heading
        id={id}
        className={cn('text-card-title', amountFirst ? 'min-w-0 shrink-999 truncate' : 'shrink-0')}
      >
        {title}
      </Heading>
      <div
        className={cn(
          'grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-end',
          amountFirst ? 'flex-auto' : 'flex-1',
        )}
      >
        {children && (
          <div
            className={cn(
              'col-start-1 row-start-1 -my-1.5 max-w-full max-sm:-my-2.5 pointer-coarse:-my-2.5',
              note && 'invisible',
            )}
          >
            {children}
          </div>
        )}
        <p
          ref={readout}
          aria-hidden={!note || undefined}
          className='col-start-1 row-start-1 flex max-w-full min-w-0 items-center self-center text-body-small whitespace-nowrap text-muted-foreground'
        >
          {note && (
            <>
              {showIcon && <span className='mr-2 flex shrink-0'>{note.icon}</span>}
              <span className='truncate'>{note.when}</span>
              {note.amount && <span className='shrink-0 numeric'>{`\u00a0· ${note.amount}`}</span>}
              {note.detail && <span className='truncate'>{`\u00a0· ${note.detail}`}</span>}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

export function PanelBarChart({
  rows,
  series,
  currency,
  label,
  xLabel,
  xShortLabel = xLabel,
  xTicks = [],
  faded,
  usual,
  size = 'panel',
  onInspect,
}: {
  rows: Record<string, number>[];
  series: PanelBarSeries[];
  currency: string | null;
  label: string;
  xLabel: (index: number) => string;
  xShortLabel?: (index: number) => string;
  xTicks?: number[];
  faded?: (index: number) => boolean;
  usual?: number;
  size?: PanelChartSize;
  onInspect: (index: number | null) => void;
}) {
  const data = rows.map((row, index) => ({...row, index}));
  const ticks = axisTicks(
    0,
    Math.max(
      0,
      ...rows.flatMap((row) => series.map(({key}) => Math.round(row[key] * 100))),
      Math.round((usual ?? 0) * 100),
    ),
  );
  const axisLabel = (value: number) =>
    currency === null ? formatCompactCount(value) : formatAxisMoney(value, currency);
  const {width: labelWidth, measurer} = useLabelWidth(ticks.map(axisLabel));
  const yWidth = labelWidth + Y_GAP + 1;
  const {ref: chart, width: chartWidth} = useWidth();
  const {width: xWidth, measurer: xMeasurer} = useLabelWidth([xTicks.map(xLabel).join('')], X_TICK);
  const xRoom = chartWidth - yWidth - RIGHT;
  const hasRoom = xWidth + (xTicks.length - 1) * TICK_GAP <= xRoom;
  const xWords = hasRoom ? xLabel : xShortLabel;

  return (
    <div ref={chart} className='relative'>
      {measurer}
      <div className='absolute inset-x-0 top-0 h-0 overflow-hidden'>{xMeasurer}</div>
      <ChartContainer
        className={cn('aspect-auto w-full cursor-default', PANEL_CHART_HEIGHTS[size])}
        config={Object.fromEntries(series.map(({key, tone}) => [key, {color: TONES[tone]}]))}
        role='img'
        aria-label={label}
      >
        <BarChart
          data={data}
          margin={{left: 0, right: RIGHT, top: 12, bottom: 0}}
          barGap={1}
          barCategoryGap='22%'
        >
          <CartesianGrid vertical={false} stroke='var(--color-border)' />
          <XAxis
            dataKey='index'
            ticks={xTicks.length > 0 ? xTicks : undefined}
            interval='preserveStartEnd'
            minTickGap={TICK_GAP}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value: number) => xWords(value)}
            tick={({x, y, payload, width}: XAxisTickContentProps) => (
              <EdgeLabel
                x={Number(x)}
                y={Number(y)}
                left={yWidth}
                width={Number(width)}
                label={xWords(Number(payload.value))}
              />
            )}
          />
          <YAxis
            width={yWidth}
            tickLine={false}
            tickSize={0}
            tickMargin={Y_GAP}
            axisLine={false}
            domain={[0, ticks[ticks.length - 1]]}
            ticks={ticks}
            interval={0}
            tick={{className: cn(Y_TICK, 'fill-muted-foreground')}}
            tickFormatter={axisLabel}
          />
          <ChartTooltip
            cursor={{fill: 'var(--color-foreground)', fillOpacity: 0.05, stroke: 'none'}}
            // Recharts: mounts a function `content` as a new component on every render.
            content={<InspectedBar onInspect={onInspect} />}
          />
          {series.map(({key, outlined}) => {
            const edge = outlined ? `var(--color-${key})` : undefined;
            const fill = outlined ? OUTLINED_FILL : 1;
            const edgeWidth = outlined ? 1.5 : undefined;
            return (
              <Bar
                key={key}
                dataKey={key}
                fill={`var(--color-${key})`}
                fillOpacity={fill}
                stroke={edge}
                strokeWidth={edgeWidth}
                maxBarSize={48}
                isAnimationActive={false}
              >
                {faded &&
                  data.map(({index}) => {
                    const opacity = faded(index) ? FADED : 1;
                    return (
                      <Cell
                        key={index}
                        stroke={edge}
                        strokeWidth={edgeWidth}
                        fillOpacity={Math.round(fill * opacity * 100) / 100}
                        strokeOpacity={opacity}
                      />
                    );
                  })}
              </Bar>
            );
          })}
          {usual !== undefined && (
            <ReferenceLine
              y={usual}
              stroke='var(--color-muted-foreground)'
              strokeOpacity={0.6}
              strokeDasharray='4 4'
            />
          )}
        </BarChart>
      </ChartContainer>
    </div>
  );
}

// Recharts: clones the `content` element with the bar's props.
function InspectedBar({
  active,
  payload,
  onInspect,
}: {
  active?: boolean;
  payload?: readonly {payload?: unknown}[];
  onInspect: (index: number | null) => void;
}) {
  const row = payload?.[0]?.payload as {index: number} | undefined;
  return <Scrub index={active && row ? row.index : null} onScrub={onInspect} />;
}

function EdgeLabel({
  x,
  y,
  left,
  width,
  label,
}: {
  x: number;
  y: number;
  left: number;
  width: number;
  label: string;
}) {
  const ref = useRef<SVGTextElement>(null);
  const [textWidth, setTextWidth] = useState(0);
  useLayoutEffect(() => setTextWidth(ref.current?.getComputedTextLength() ?? 0), [label]);
  const start = Math.max(left, Math.min(x - textWidth / 2, left + width - textWidth));
  return (
    <text
      ref={ref}
      x={start}
      y={y}
      dy='0.71em'
      className={cn(X_TICK, 'recharts-cartesian-axis-tick-value fill-muted-foreground')}
    >
      {label}
    </text>
  );
}
