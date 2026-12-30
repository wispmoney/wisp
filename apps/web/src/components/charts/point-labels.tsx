import {useCallback, useRef} from 'react';

import {useWide} from '@/components/core/use-wide';
import {cn} from '@/utils/cn';

import {chartDates, dateShift, datesToTry} from './chart-dates';
import type {RowRoom} from './row-places';
import {useRowPlaces} from './use-row-places';
import {indexScale, shareFromLeft} from './value-scale';

export type LabelledPoint = {key: string; label: string};

export function PointLabels({points}: {points: LabelledPoint[]}) {
  const wide = useWide();
  const row = useRef<HTMLDivElement>(null);
  const count = points.length;
  const most = wide ? 5 : 3;
  const tried = datesToTry(count, most).flatMap((index) => {
    const point = points[index];
    return point ? [{...point, index}] : [];
  });
  const place = useCallback((room: RowRoom) => chartDates(room, count, most), [count, most]);
  const {places: shown} = useRowPlaces(row, tried.map(({label}) => label).join(), place);
  const x = indexScale(count);
  return (
    <div
      ref={row}
      aria-hidden
      data-chart-labels=''
      className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] h-[1lh] text-tick text-ink-quiet'
    >
      {tried.map(({index, key, label}) => (
        <span
          key={key}
          className={cn('absolute whitespace-nowrap', !shown.includes(index) && 'invisible')}
          style={{
            left: shareFromLeft(x(index)),
            translate: `${-100 * dateShift(index, count)}%`,
          }}
        >
          {label}
        </span>
      ))}
    </div>
  );
}
