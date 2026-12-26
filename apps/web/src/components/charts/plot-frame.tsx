import type {ReactNode} from 'react';

import {useWide} from '@/components/core/use-wide';

import {SHARE_OF_SLOT, WIDEST} from './bar-shapes';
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

type ChartRoomProps = {loadingIn?: undefined} | {loadingIn: string | null; bars: number};

export function ChartRoom(props: ChartRoomProps) {
  if (props.loadingIn !== undefined)
    return <PlotBones count={props.bars} currency={props.loadingIn} />;
  return <div data-testid='chart-room' className='mb-chart-after h-chart' />;
}

const BONE_HEIGHTS = [56, 72, 48, 64, 80, 52, 68, 60, 44, 76, 58, 70];

function PlotBones({count, currency}: {count: number; currency: string | null}) {
  return (
    <PlotFrame ticks={[]} y={() => 0} currency={currency}>
      <div aria-hidden data-bar-bones='' className='flex items-end'>
        {Array.from({length: count}, (_, index) => (
          <span key={index} className='flex h-full flex-1 items-end justify-center'>
            <span
              className='bg-bone motion-safe:animate-breathe'
              style={{
                width: `${SHARE_OF_SLOT * 100}%`,
                maxWidth: WIDEST,
                height: `${BONE_HEIGHTS[index % BONE_HEIGHTS.length]}%`,
              }}
            />
          </span>
        ))}
      </div>
    </PlotFrame>
  );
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
