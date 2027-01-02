import {useId} from 'react';

import {onlyItem} from '@/utils/only-item';

import {GridLines, MissingPattern} from './plot-lines';
import {
  PLOT_HEIGHT,
  PLOT_WIDTH,
  type Point,
  shareFromLeft,
  shareFromTop,
  smoothPath,
} from './value-scale';

const AROUND = {
  x: -PLOT_WIDTH,
  width: 3 * PLOT_WIDTH,
  y: -PLOT_HEIGHT,
  height: 3 * PLOT_HEIGHT,
};

type LineDrawingProps = {
  scale: {
    ticks: readonly number[];
    base: number;
    x: (index: number) => number;
    y: (cents: number) => number;
  };
  count: number;
  known: readonly Point[][];
  compared: readonly Point[][];
  missing?: readonly (readonly [left: number, right: number])[];
  carried?: readonly {from: number; to: number}[];
  unfinished: Point | null;
};

export function LineDrawing({
  scale: {ticks, base, x, y},
  count,
  known,
  compared,
  missing = [],
  carried = [],
  unfinished,
}: LineDrawingProps) {
  const ids = useId();
  const top = y(Math.max(...ticks));
  const bottom = y(Math.min(...ticks));
  return (
    <>
      <svg
        aria-hidden
        viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
        preserveAspectRatio='none'
        className='absolute inset-0 size-full overflow-visible'
      >
        <defs>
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
          <MissingPattern id={`${ids}-hatch`} />
          <mask id={`${ids}-faint`} maskUnits='userSpaceOnUse' {...AROUND}>
            <rect {...AROUND} fill='white' />
            {carried.map(({from, to}) => (
              <rect
                key={from}
                {...AROUND}
                x={x(Math.max(0, from - 1))}
                width={to === count - 1 ? AROUND.width : x(to) - x(Math.max(0, from - 1))}
                fillOpacity='.6'
                data-chart-carried=''
              />
            ))}
          </mask>
        </defs>
        <GridLines ticks={ticks} y={y} />
        {missing.map(([left, right]) => (
          <rect
            key={left}
            data-chart-missing=''
            x={left}
            width={right - left}
            y={top}
            height={bottom - top}
            fill={`url(#${ids}-hatch)`}
          />
        ))}
        <g data-chart-known='' mask={carried.length > 0 ? `url(#${ids}-faint)` : undefined}>
          {known.map((drawn) => {
            const line = smoothPath(drawn, x, y);
            const from = drawn[0]?.index ?? 0;
            const [start, end] = [x(from), x(from + drawn.length - 1)];
            const alone = onlyItem(drawn);
            return (
              <g key={from}>
                {/* https://www.w3.org/TR/SVG2/pservers.html#LinearGradientElementGradientUnitsAttribute: a gradient sized to its shape paints nothing on a flat one. */}
                <linearGradient
                  id={`${ids}-ink-${from}`}
                  gradientUnits='userSpaceOnUse'
                  x1={start}
                  x2={end}
                >
                  <stop stopColor='var(--color-bloom-start)' />
                  <stop offset='.6' stopColor='var(--color-spending)' />
                  <stop offset='1' stopColor='var(--color-bloom-end)' />
                </linearGradient>
                <path
                  d={`${line} L${end} ${y(base)} L${start} ${y(base)} Z`}
                  fill={`url(#${ids}-bloom)`}
                  mask={`url(#${ids}-veil)`}
                />
                {alone && count > 1 && (
                  <line
                    x1={start}
                    x2={start + 0.01}
                    y1={y(alone.cents)}
                    y2={y(alone.cents)}
                    stroke='var(--color-paper)'
                    strokeWidth='14'
                    strokeLinecap='round'
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                <path
                  d={alone ? `${line} h0.01` : line}
                  fill='none'
                  stroke={alone ? 'var(--color-spending)' : `url(#${ids}-ink-${from})`}
                  strokeWidth={alone ? 6 : 2.45}
                  strokeLinecap='round'
                  vectorEffect='non-scaling-stroke'
                  data-chart-line=''
                />
              </g>
            );
          })}
        </g>
        {compared.map((drawn) => (
          <path
            key={drawn[0]?.index}
            d={smoothPath(drawn, x, y)}
            fill='none'
            stroke='var(--color-usual)'
            strokeDasharray='4 4'
            strokeWidth='1.6'
            vectorEffect='non-scaling-stroke'
            data-testid='usual-line'
          />
        ))}
      </svg>
      {unfinished && (
        <span
          aria-hidden
          data-chart-unfinished=''
          className='pointer-events-none absolute size-chart-end -translate-1/2 rounded-full border-2 border-spending bg-paper'
          style={{
            left: shareFromLeft(x(unfinished.index)),
            top: shareFromTop(y(unfinished.cents)),
          }}
        />
      )}
    </>
  );
}
