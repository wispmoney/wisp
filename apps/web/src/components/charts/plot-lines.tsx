import {PLOT_WIDTH} from './value-scale';

export function GridLines({
  ticks,
  y,
  width = PLOT_WIDTH,
}: {
  ticks: readonly number[];
  y: (cents: number) => number;
  width?: number;
}) {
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
