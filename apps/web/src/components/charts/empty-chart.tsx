import type {ReactNode} from 'react';

import {EmptyText, type EmptyWords} from '@/components/core/empty-text';
import {HoldRoom} from '@/components/core/hold-room';

import {GridLines} from './plot-frame';
import {type LabelledPoint, PointLabels} from './point-labels';
import {PLOT_HEIGHT, PLOT_WIDTH, valueScale} from './value-scale';

const FRAME = valueScale([0, 300_000], {zero: 'always'});

function EmptyFrame({dates}: {dates?: LabelledPoint[]}) {
  return (
    <div
      aria-hidden
      data-testid='chart-room'
      className='pointer-events-none mb-chart-after h-chart font-text'
    >
      <div className='relative size-full'>
        <svg
          viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
          preserveAspectRatio='none'
          className='absolute inset-0 size-full overflow-visible'
        >
          <GridLines ticks={FRAME.ticks} y={FRAME.y} />
        </svg>
        {dates && <PointLabels points={dates} />}
      </div>
    </div>
  );
}

type PageRoom = {room?: ReactNode; dates?: LabelledPoint[]; hasNoChart?: boolean};
type EmptyChartProps = EmptyWords & (({size?: 'page'} & PageRoom) | {size: 'section'});

export function EmptyChart(props: EmptyChartProps) {
  if (props.size === 'section') return <EmptyText {...props} />;
  const {room, dates, hasNoChart = false, size = 'page', ...words} = props;
  return (
    <div>
      <HoldRoom
        room={[
          room && (
            <div inert key='room'>
              {room}
            </div>
          ),
        ]}
      >
        <EmptyText size={size} {...words} />
      </HoldRoom>
      {!hasNoChart && <EmptyFrame dates={dates} />}
    </div>
  );
}
