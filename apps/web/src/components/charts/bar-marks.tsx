import {useId} from 'react';

import {type BarPlace, barPath} from './bar-shapes';
import {type BarPart, type BarSeries, type BarState, barShade} from './period-bar';

const TIP = 2;
const OUTLINE = 1.6;
const SMALLEST_OPEN = 2 * OUTLINE + 1;
const SMALLEST_STRIPED = TIP + 5;
const STRIPES = {every: 7, wide: 3, chosen: 4.5};

export function Bar({
  series,
  state,
  isChosen,
  place,
  base,
  end,
}: {
  series: BarSeries;
  state: BarState;
  isChosen: boolean;
  place: BarPlace;
  base: number;
  end: number;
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
  const isStriped = state === 'partly-covered';
  const height = Math.max(isStriped ? SMALLEST_STRIPED : TIP, Math.abs(end - base));
  const body = {
    x: place.left,
    width: place.width,
    y: away < 0 ? base - height + TIP : base,
    height: height - TIP,
  };
  const [head, foot] = away < 0 ? [0, 1] : [1, 0];
  return (
    <g {...mark}>
      {isStriped ? (
        <pattern
          id={id}
          width={STRIPES.every}
          height={STRIPES.every}
          patternUnits='userSpaceOnUse'
          patternTransform='rotate(45)'
        >
          <rect width={STRIPES.every} height={STRIPES.every} style={{fill: shade('between')}} />
          <rect
            width={isChosen ? STRIPES.chosen : STRIPES.wide}
            height={STRIPES.every}
            style={{fill: shade('stripe')}}
          />
        </pattern>
      ) : (
        <linearGradient id={id} x1='0' x2='0' y1={head} y2={foot}>
          <stop style={{stopColor: shade('head')}} />
          <stop offset='1' style={{stopColor: shade('foot')}} />
        </linearGradient>
      )}
      <path d={barPath(place, base, base + away * height, 0)} style={{fill: shade('tip')}} />
      <rect {...body} fill={`url(#${id})`} />
    </g>
  );
}
