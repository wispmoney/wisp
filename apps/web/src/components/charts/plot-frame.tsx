import type {ReactNode} from 'react';

import {BONE} from '@/components/core/bone-look';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {useWide} from '@/components/core/use-wide';
import {cn} from '@/utils/cn';

import {CORNER, SHARE_OF_SLOT, WIDEST} from './bar-shapes';
import {type LabelledPoint, PointLabels} from './point-labels';
import {PLOT_HEIGHT, PLOT_WIDTH, axisLabels, shareFromTop, valueScale} from './value-scale';

const SMALLEST_AXIS = {cents: 150_000, counts: 100};

type PlotFrameProps = {
  ticks: readonly number[];
  y: (cents: number) => number;
  roomFor?: readonly number[];
  currency: string | null;
  isLoading?: boolean;
  isWide?: boolean;
  above?: ReactNode;
  children: ReactNode;
};

export function PlotFrame({
  ticks,
  y,
  roomFor = [],
  currency,
  isLoading = false,
  isWide,
  above,
  children,
}: PlotFrameProps) {
  const pageIsWide = useWide();
  const wide = isWide ?? pageIsWide;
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
      className={cn(
        'mb-chart-after grid h-chart grid-cols-[auto_minmax(0,1fr)] gap-x-chart-gap pr-chart-gap font-text',
        above && 'grid-rows-[auto_minmax(0,1fr)]',
      )}
    >
      {above && (
        <div aria-hidden className='col-span-2'>
          {above}
        </div>
      )}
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
            {isLoading ? <BoneOver>{labels[index]}</BoneOver> : labels[index]}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

type ChartRoomProps =
  | {loadingIn?: undefined; children?: ReactNode}
  | {loadingIn: string | null; bars?: number; dates?: LabelledPoint[]; isWide?: boolean};

export function ChartRoom(props: ChartRoomProps) {
  if (props.loadingIn === undefined)
    return (
      <div
        data-testid='chart-room'
        className='mb-chart-after grid h-chart content-center font-text text-detail text-pretty text-ink-quiet'
      >
        {props.children}
      </div>
    );
  return props.bars === undefined ? (
    <LineBones currency={props.loadingIn} dates={props.dates} isWide={props.isWide} />
  ) : (
    <BarBones count={props.bars} currency={props.loadingIn} />
  );
}

const LOADING_SCALE = valueScale([0, 2 * SMALLEST_AXIS.cents], {zero: 'always'});
const LOADING_DATES = 3;

function LineBones({
  currency,
  dates,
  isWide,
}: {
  currency: string | null;
  dates?: LabelledPoint[];
  isWide?: boolean;
}) {
  const {ticks, y} = LOADING_SCALE;
  return (
    <PlotFrame isLoading isWide={isWide} ticks={ticks} y={y} currency={currency}>
      <div aria-hidden className='relative'>
        <svg
          data-stands
          viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
          preserveAspectRatio='none'
          className='absolute inset-0 size-full overflow-visible'
        >
          <GridLines ticks={ticks} y={y} />
        </svg>
        {dates ? (
          <PointLabels points={dates} />
        ) : (
          <div className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] flex h-[1lh] justify-between text-tick'>
            {Array.from({length: LOADING_DATES}, (_, index) => (
              <WordBone key={index} className='w-9' />
            ))}
          </div>
        )}
      </div>
    </PlotFrame>
  );
}

const BONE_HEIGHTS = [56, 72, 48, 64, 80, 52, 68, 60, 44, 76, 58, 70];

function BarBones({count, currency}: {count: number; currency: string | null}) {
  return (
    <PlotFrame ticks={[]} y={() => 0} currency={currency}>
      <div aria-hidden data-bar-bones='' className='flex items-end'>
        {Array.from({length: count}, (_, index) => (
          <span key={index} className='flex h-full flex-1 items-end justify-center'>
            <span
              className={cn('outline-shape', BONE)}
              style={{
                width: `${SHARE_OF_SLOT * 100}%`,
                maxWidth: WIDEST,
                borderRadius: `${CORNER}px ${CORNER}px 0 0`,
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
