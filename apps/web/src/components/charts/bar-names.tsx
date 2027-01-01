import {cn} from '@/utils/cn';

import {ChartPin} from './chart-pin';
import type {useBarNames} from './use-bar-names';
import {usePin} from './use-pin';

type BarNamesProps = ReturnType<typeof useBarNames>['names'] & {
  shown: number | null;
  namesOnce?: boolean;
  untilMeasured?: string;
};

export function BarNames({
  row,
  width,
  places,
  bars,
  shown,
  namesOnce = false,
  untilMeasured,
}: BarNamesProps) {
  const slot = width / Math.max(1, bars.length);
  const {ref: pin, at: pinAt, covers} = usePin(slot * ((shown ?? 0) + 0.5), width);
  const chosen = shown === null ? undefined : bars[shown];
  const tickAt = (at: number) => {
    const place = places[at];
    return place && bars[place.index]?.tick;
  };
  const isNamed = (at: number) =>
    !(namesOnce && [tickAt(at - 1), chosen?.tick].includes(tickAt(at)));
  const waits = untilMeasured !== undefined && places.length === 0;
  return (
    <>
      <div
        ref={row}
        data-chart-labels=''
        className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] h-[1lh] text-tick text-ink-quiet'
      >
        {bars.map(({key, tick}, index) => {
          const at = places.findIndex((place) => place.index === index);
          const place = places[at];
          const placed = place && isNamed(at) && !(chosen && covers(place)) ? place : undefined;
          return (
            <span
              key={key}
              className={cn(
                'absolute left-0 whitespace-nowrap',
                waits ? ['-translate-x-1/2', untilMeasured] : !placed && 'invisible',
              )}
              style={{left: waits ? `${((index + 0.5) / bars.length) * 100}%` : placed?.left}}
            >
              {tick}
            </span>
          );
        })}
      </div>
      {chosen && (
        <ChartPin
          key={chosen.key}
          ref={pin}
          className='top-[calc(100%+var(--spacing-tick-gap)+0.5lh)] -translate-y-1/2'
          style={{left: pinAt}}
        >
          {chosen.tick}
        </ChartPin>
      )}
    </>
  );
}
