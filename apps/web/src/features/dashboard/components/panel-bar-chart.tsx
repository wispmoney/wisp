import {useLayoutEffect, useRef, useState} from 'react';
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
import {Scrub} from './chart-scrub';
import {X_TICK, Y_GAP, Y_TICK, useLabelWidth} from './use-label-width';

/** Every panel bar chart's height, which its loading placeholder keeps too. */
export const PANEL_CHART_HEIGHT = 'h-40 sm:h-44';

const TONES = {out: 'var(--color-chart-primary)', in: 'var(--color-success)'} as const;

export type PanelBarSeries = {key: string; tone: keyof typeof TONES};

/** What the note above the chart says of the inspected bar: when, and an amount kept whole after it. */
export type PanelChartNote = {when: string; amount?: string};

/**
 * A properties panel's bars over time, on a value ruler from zero. Inspecting a bar hands its slot to `onInspect`
 * for the panel's headline to show, and null once inspection ends; there is no floating readout. The bar's date or
 * period goes in a one-line note above the chart, so nothing moves under the pointer.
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
  note,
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
  /** A slot still running, drawn at half strength. */
  faded?: (index: number) => boolean;
  /** An amount marked by a faint dashed line. */
  usual?: number;
  /** The inspected bar's note; the row is kept empty otherwise. */
  note?: PanelChartNote | null;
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
      {/* One line at any size: the words give way, the amount stays whole. */}
      <p
        data-testid='chart-note'
        className='flex h-6 min-w-0 items-center text-body-small whitespace-nowrap text-muted-foreground'
      >
        {note && (
          <>
            <span className='truncate'>{note.when}</span>
            {note.amount && <span className='shrink-0 numeric'>{`\u00a0· ${note.amount}`}</span>}
          </>
        )}
      </p>
      <ChartContainer
        className={cn('aspect-auto w-full', PANEL_CHART_HEIGHT)}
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
            content={({active, payload}) => {
              const row = payload?.[0]?.payload as {index: number} | undefined;
              return <Scrub index={active && row ? row.index : null} onScrub={onInspect} />;
            }}
          />
          {series.map(({key}) => (
            <Bar
              key={key}
              dataKey={key}
              fill={`var(--color-${key})`}
              maxBarSize={48}
              isAnimationActive={false}
            >
              {faded &&
                data.map(({index}) => <Cell key={index} fillOpacity={faded(index) ? 0.5 : 1} />)}
            </Bar>
          ))}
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
