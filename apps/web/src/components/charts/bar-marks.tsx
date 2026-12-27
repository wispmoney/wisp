import {useId} from 'react';

import {cn} from '@/utils/cn';

import {type BarPlace, barPath} from './bar-shapes';
import {type BarPart, type BarSeries, type BarState, barShade} from './period-bar';
import {useBoxWidth} from './use-box-width';

const TIP = 2;
const OUTLINE = 1.6;
const SMALLEST_OPEN = 2 * OUTLINE + 1;

export function Bar({
  series,
  state,
  isChosen,
  place,
  base,
  end,
  hatch,
}: {
  series: BarSeries;
  state: BarState;
  isChosen: boolean;
  place: BarPlace;
  base: number;
  end: number;
  hatch: string;
}) {
  const id = useId();
  const mark = {'data-bar': state, 'data-tone': series.tone};
  if (base === end || place.width <= 0) return <g {...mark} />;
  const away = end < base ? -1 : 1;
  const shade = (part: BarPart) => barShade(series, part, isChosen);
  if (state === 'so-far') {
    const edge = Math.min(OUTLINE, place.width / 4);
    const height = Math.max(SMALLEST_OPEN, Math.abs(end - base));
    return (
      <g {...mark}>
        <path
          d={barPath(place, base, base + away * height, edge)}
          style={{fill: shade('open'), stroke: shade('tip')}}
          strokeWidth={edge}
        />
      </g>
    );
  }
  const height = Math.max(TIP, Math.abs(end - base));
  const body = {
    x: place.left,
    width: place.width,
    y: away < 0 ? base - height + TIP : base,
    height: height - TIP,
  };
  const [head, foot] = away < 0 ? [0, 1] : [1, 0];
  return (
    <g {...mark}>
      <linearGradient id={id} x1='0' x2='0' y1={head} y2={foot}>
        <stop style={{stopColor: shade('head')}} />
        <stop offset='1' style={{stopColor: shade('foot')}} />
      </linearGradient>
      <path d={barPath(place, base, base + away * height, 0)} style={{fill: shade('tip')}} />
      <rect {...body} fill={`url(#${id})`} />
      {state === 'partly-covered' && <rect {...body} fill={hatch} />}
    </g>
  );
}

const NAME_GAP = 3;

export function UsualName({
  name,
  line,
  slot,
  width,
  isFree,
}: {
  name: string;
  line: number;
  slot: number;
  width: number;
  isFree: readonly boolean[];
}) {
  const {ref, width: own} = useBoxWidth();
  const half = own / 2;
  let widest = {from: 0, to: 0};
  let from = 0;
  isFree.forEach((free, index) => {
    if (!free) from = index + 1;
    else if (index + 1 - from >= widest.to - widest.from) widest = {from, to: index + 1};
  });
  const fits = (widest.to - widest.from) * slot >= own;
  const centre = fits ? ((widest.from + widest.to) / 2) * slot : 0;
  return (
    <span
      ref={ref}
      data-usual-name=''
      className={cn(
        'absolute -translate-x-1/2 -translate-y-full px-1 text-tick whitespace-nowrap text-ink-quiet',
        !fits && 'rounded-focus bg-paper',
      )}
      style={{left: Math.max(half, Math.min(centre, width - half)), top: line - NAME_GAP}}
    >
      {name}
    </span>
  );
}
