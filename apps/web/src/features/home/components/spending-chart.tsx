import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useId,
  useImperativeHandle,
  useRef,
} from 'react';

import {useWide} from '@/components/core/use-wide';
import {CHART_TOUCH_AREA, useChartTouch} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import {dateShift} from '../utils/chart-dates';
import {PLOT_HEIGHT, PLOT_WIDTH, chartScale, runsOf, smoothPath} from '../utils/chart-scale';
import type {SpendingDay} from '../utils/spending-days';
import {axisMoney, dayLabel} from '../utils/spending-words';
import {useChartDates} from './use-chart-dates';

const SMALLEST_AXIS_CENTS = 150_000;

type SpendingChartProps = {
  ref?: RefObject<HTMLDivElement | null>;
  days: SpendingDay[];
  roomFor?: SpendingDay[];
  at: number;
  currency: string;
  label: string;
  valueText: string;
  onPick: (index: number | null) => void;
  onOpen: () => void;
};

export function SpendingChart({
  ref,
  days,
  roomFor = [],
  at,
  currency,
  label,
  valueText,
  onPick,
  onOpen,
}: SpendingChartProps) {
  const wide = useWide();
  const ids = useId();
  const {ticks, x, y} = chartScale(days);
  const count = days.length;
  const dates = useRef<HTMLDivElement>(null);
  const shownDates = useChartDates(dates, days.map(({date}) => date).join(), wide ? 5 : 3);
  const day = days[at];
  const pick = (area: HTMLElement | null, clientX: number) => {
    const box = area!.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    onPick(count <= 1 ? 0 : Math.round(share * (count - 1)));
  };
  const {ref: plot, handlers} = useChartTouch({show: pick});
  useImperativeHandle(ref, () => plot.current!);
  const onMouseDrag = (event: PointerEvent<HTMLDivElement>) => {
    const {currentTarget, pointerId, pointerType} = event;
    if (pointerType !== 'mouse') return;
    if (event.type === 'pointerdown' && event.button === 0)
      currentTarget.setPointerCapture(pointerId);
    if (currentTarget.hasPointerCapture(pointerId)) pick(currentTarget, event.clientX);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter') return onOpen();
    if (event.key === 'Escape') return onPick(null);
    const to = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      PageDown: at - 7,
      PageUp: at + 7,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onPick(Math.min(count - 1, Math.max(0, to)));
  };

  const known = runsOf(days, (entry) => entry.known);
  const unknown = runsOf(days, (entry) => !entry.known);
  const pointsOf = (
    run: {from: number; to: number},
    value: (entry: SpendingDay) => number | null,
  ) =>
    days
      .slice(run.from, run.to + 1)
      .map((entry, offset) => ({index: run.from + offset, cents: value(entry) ?? 0}));
  const usualRuns = runsOf(days, (entry) => entry.usual !== null);
  const step = count <= 1 ? PLOT_WIDTH : PLOT_WIDTH / (count - 1);
  const left = (index: number) => `${(x(index) / PLOT_WIDTH) * 100}%`;
  const top = (cents: number) => `${(y(cents) / PLOT_HEIGHT) * 100}%`;
  const reading = day?.through ?? null;
  const axisRoom = [...ticks, ...chartScale(roomFor).ticks, SMALLEST_AXIS_CENTS];

  return (
    <div
      data-testid='chart-room'
      className='mb-chart-after grid h-chart grid-cols-[auto_minmax(0,1fr)] gap-chart-gap pr-chart-gap font-text'
    >
      <div aria-hidden className='relative text-axis text-ink-quiet tabular-nums'>
        <span className='invisible block h-0 overflow-hidden whitespace-pre-line'>
          {axisRoom.map((tick) => axisMoney(tick, currency, wide)).join('\n')}
        </span>
        {ticks.map((tick) => (
          <span
            key={tick}
            className='absolute right-0 -translate-y-1/2 whitespace-nowrap'
            style={{top: top(tick)}}
          >
            {axisMoney(tick, currency, wide)}
          </span>
        ))}
      </div>
      <div
        ref={plot}
        role='slider'
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={at + 1}
        aria-valuetext={valueText}
        data-testid='spending-chart'
        data-home-focus='chart'
        className={cn(
          CHART_TOUCH_AREA,
          'relative cursor-crosshair rounded-focus focus-ring focus-inside',
        )}
        {...handlers}
        onPointerDown={onMouseDrag}
        onPointerMove={onMouseDrag}
        onKeyDown={onKeyDown}
      >
        <svg
          aria-hidden
          viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
          preserveAspectRatio='none'
          className='absolute inset-0 size-full overflow-visible'
        >
          <defs>
            <linearGradient id={`${ids}-ink`}>
              <stop stopColor='var(--color-bloom-start)' />
              <stop offset='.6' stopColor='var(--color-spending)' />
              <stop offset='1' stopColor='var(--color-bloom-end)' />
            </linearGradient>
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
            <pattern
              id={`${ids}-hatch`}
              width='8'
              height='8'
              patternUnits='userSpaceOnUse'
              patternTransform='rotate(45)'
            >
              <rect width='2' height='8' fill='var(--color-grid)' />
            </pattern>
          </defs>
          {ticks.map((tick) => (
            <path
              key={tick}
              d={`M0 ${y(tick)} H${PLOT_WIDTH}`}
              stroke='var(--color-grid)'
              strokeDasharray={tick === 0 ? undefined : '3 4'}
              vectorEffect='non-scaling-stroke'
            />
          ))}
          {unknown.map(({from, to}) => (
            <rect
              key={from}
              data-testid='missing-days'
              x={Math.max(0, x(from) - step / 2)}
              width={Math.min(PLOT_WIDTH, x(to) + step / 2) - Math.max(0, x(from) - step / 2)}
              y={y(ticks[ticks.length - 1])}
              height={y(ticks[0]) - y(ticks[ticks.length - 1])}
              fill={`url(#${ids}-hatch)`}
            />
          ))}
          {known.map((run) => {
            const points = pointsOf(run, (entry) => entry.through);
            const line = smoothPath(points, x, y);
            const end = x(run.to);
            const start = x(run.from);
            return (
              <g key={run.from}>
                <path
                  d={`${line} L${end} ${y(0)} L${start} ${y(0)} Z`}
                  fill={`url(#${ids}-bloom)`}
                  mask={`url(#${ids}-veil)`}
                />
                <path
                  d={points.length === 1 ? `${line} h0.01` : line}
                  fill='none'
                  stroke={`url(#${ids}-ink)`}
                  strokeWidth='2.45'
                  strokeLinecap='round'
                  vectorEffect='non-scaling-stroke'
                  data-testid='spending-line'
                />
              </g>
            );
          })}
          {usualRuns.map((run) => (
            <path
              key={run.from}
              d={smoothPath(
                pointsOf(run, (entry) => entry.usual),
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
        <div
          ref={dates}
          aria-hidden
          data-testid='chart-dates'
          className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] text-tick text-ink-quiet'
        >
          {days.map(({date}, index) => (
            <span
              key={date}
              className={cn(
                'absolute whitespace-nowrap',
                !shownDates.includes(index) && 'invisible',
              )}
              style={{
                left: left(index),
                translate: `${-100 * dateShift(index, count)}%`,
              }}
            >
              {dayLabel(date)}
            </span>
          ))}
        </div>
        {day && (
          <div aria-hidden className='pointer-events-none'>
            <span
              data-chart-guide=''
              className='absolute bottom-[2%] border-l border-dashed border-action'
              style={{left: left(at), top: top(reading ?? 0)}}
            >
              {reading !== null && (
                <span className='absolute size-chart-dot -translate-x-[55%] -translate-y-1/2 rounded-round border-2 border-paper bg-spending shadow-chart-dot' />
              )}
            </span>
            <span
              data-chart-pin=''
              className='absolute flex min-h-pin -translate-x-1/2 -translate-y-[calc(100%+var(--spacing-pin-lift))] items-center rounded-pin border border-rule bg-paper px-2.25 py-1 text-pin whitespace-nowrap text-ink shadow-pin'
              style={{
                left: `clamp(var(--spacing-pin-edge), ${left(at)}, 100% - var(--spacing-pin-edge))`,
                top: top(reading ?? 0),
              }}
            >
              {dayLabel(day.date)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
