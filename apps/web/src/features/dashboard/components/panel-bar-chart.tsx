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
import {cn} from '@/utils/cn';

import {axisFormatter, axisTicks} from '../utils/chart-axis';
import {PANEL_CHART_HEIGHTS, type PanelChartSize} from '../utils/panel-chart-heights';
import {Scrub} from './chart-scrub';
import {X_TICK, Y_GAP, Y_TICK, useLabelWidth} from './use-label-width';

const TONES = {out: 'var(--color-chart-primary)', in: 'var(--color-chart-in)'} as const;

// A faded bar keeps 3:1 against the panel, the contrast a chart mark needs to be seen.
const FADED = 0.7;

export type PanelBarSeries = {
  key: string;
  tone: keyof typeof TONES;
  /** Drawn as an outline over a faint fill, so it differs from the other series by more than colour. */
  outlined?: boolean;
};

const OUTLINED_FILL = 0.2;

/** What the chart's title line says of the inspected bar: when, an amount kept whole after it, and a detail after that. */
export type PanelChartNote = {when: string; amount?: string; detail?: string; icon?: ReactNode};

/**
 * A chart's title with the inspected bar's note on the right of the same line, in place of `children` (a toggle, a
 * legend) while there is one. The line keeps its height either way, so nothing under it moves.
 */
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
  // Where an inspected amount can't fit beside the title, the title gives way first.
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
      {/* Both stay in one cell, so whichever is taller sets the line's height for good. */}
      <div
        className={cn(
          'grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-end',
          amountFirst ? 'flex-auto' : 'flex-1',
        )}
      >
        {/* A control overhangs the line, so the title sits where it does on every chart. */}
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
          data-testid='chart-readout'
          aria-hidden={!note || undefined}
          className='col-start-1 row-start-1 flex max-w-full min-w-0 items-center self-center text-body-small whitespace-nowrap text-muted-foreground'
        >
          {note && (
            <>
              {showIcon && <span className='mr-2 shrink-0'>{note.icon}</span>}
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

/**
 * A properties panel's bars over time, on a value ruler from zero. Inspecting a bar hands its slot to `onInspect`
 * for the panel's headline and the title line's note to show, and null once inspection ends; there is no floating
 * readout, so nothing moves under the pointer.
 */
export function PanelBarChart({
  rows,
  series,
  currency,
  label,
  xLabel,
  xTicks,
  faded,
  usual,
  size = 'panel',
  onInspect,
}: {
  /** One slot of bars each, every series' amount as a positive number. */
  rows: Record<string, number>[];
  series: PanelBarSeries[];
  currency: string | null;
  /** The chart's description; the panel lists the exact values elsewhere. */
  label: string;
  xLabel: (index: number) => string;
  /** The slots that may carry a label, every slot without; labels are thinned to fit. */
  xTicks?: number[];
  /** A slot drawn at half strength: one still running, or one apart from the slot that matters. */
  faded?: (index: number) => boolean;
  /** An amount marked by a faint dashed line. */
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
  const axis = axisFormatter(currency);
  const {width: labelWidth, measurer} = useLabelWidth(ticks.map((value) => axis.format(value)));
  // A pixel spare: the measured label and the drawn one can round apart.
  const yWidth = labelWidth + Y_GAP + 1;

  return (
    <div className='relative'>
      {measurer}
      <ChartContainer
        className={cn('aspect-auto w-full', PANEL_CHART_HEIGHTS[size])}
        config={Object.fromEntries(series.map(({key, tone}) => [key, {color: TONES[tone]}]))}
        role='img'
        aria-label={label}
      >
        <BarChart
          data={data}
          // Room above the top gridline for half its label.
          margin={{left: 0, right: 4, top: 12, bottom: 0}}
          barGap={1}
          barCategoryGap='22%'
        >
          <CartesianGrid vertical={false} stroke='var(--color-border)' />
          <XAxis
            dataKey='index'
            ticks={xTicks}
            interval='preserveStartEnd'
            minTickGap={16}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value: number) => xLabel(value)}
            tick={({x, y, payload, width}: XAxisTickContentProps) => (
              <EdgeLabel
                x={Number(x)}
                y={Number(y)}
                left={yWidth}
                width={Number(width)}
                label={xLabel(Number(payload.value))}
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
            tickFormatter={(value: number) => axis.format(value)}
          />
          <ChartTooltip
            cursor={{fill: 'var(--color-foreground)', fillOpacity: 0.05, stroke: 'none'}}
            // An element, not a function: Recharts mounts a function as a new component on every render, and each
            // remount would report the bar as left and inspected again.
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

/** The tooltip's stand-in: it draws nothing and reports the inspected slot. Recharts fills in the other props. */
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

/**
 * A label centred on its bar, moved inward only as far as needed: the chart cuts off what passes its edges, and the
 * value axis sits left of `left`.
 */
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
