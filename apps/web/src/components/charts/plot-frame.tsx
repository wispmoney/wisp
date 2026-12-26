import type {ReactNode} from 'react';

import {useWide} from '@/components/core/use-wide';

import {PLOT_WIDTH, axisLabels, shareFromTop} from './value-scale';

const SMALLEST_AXIS = {cents: 150_000, counts: 100};

type PlotFrameProps = {
  ticks: readonly number[];
  y: (cents: number) => number;
  roomFor?: readonly number[];
  currency: string | null;
  children: ReactNode;
};

export function PlotFrame({ticks, y, roomFor = [], currency, children}: PlotFrameProps) {
  const wide = useWide();
  const smallest = currency === null ? SMALLEST_AXIS.counts : SMALLEST_AXIS.cents;
  const labels = axisLabels(ticks, currency, wide);
  const room = [
    ...labels,
    ...axisLabels(roomFor, currency, wide),
    ...axisLabels([smallest], currency, wide),
  ];
  return (
    <div
      data-testid='chart-room'
      className='mb-chart-after grid h-chart grid-cols-[auto_minmax(0,1fr)] gap-chart-gap pr-chart-gap font-text'
    >
      <div
        aria-hidden
        data-chart-axis=''
        className='relative text-axis text-ink-quiet tabular-nums'
      >
        <span className='invisible block h-0 overflow-hidden whitespace-pre-line'>
          {room.join('\n')}
        </span>
        {ticks.map((tick, index) => (
          <span
            key={tick}
            className='absolute right-0 -translate-y-1/2 whitespace-nowrap'
            style={{top: shareFromTop(y(tick))}}
          >
            {labels[index]}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

export function ChartRoom() {
  return <div data-testid='chart-room' className='mb-chart-after h-chart' />;
}

export function GridLines({
  ticks,
  y,
  width = PLOT_WIDTH,
}: Pick<PlotFrameProps, 'ticks' | 'y'> & {width?: number}) {
  return ticks.map((tick) => (
    <path
      key={tick}
      d={`M0 ${y(tick)} H${width}`}
      stroke='var(--color-grid)'
      strokeDasharray={tick === 0 ? undefined : '3 4'}
      vectorEffect='non-scaling-stroke'
    />
  ));
}

export function MissingPattern({id}: {id: string}) {
  return (
    <pattern
      id={id}
      width='8'
      height='8'
      patternUnits='userSpaceOnUse'
      patternTransform='rotate(45)'
    >
      <rect width='2' height='8' fill='var(--color-grid)' />
    </pattern>
  );
}
