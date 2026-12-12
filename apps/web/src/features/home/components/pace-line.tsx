import type {SpendingPace} from '@wisp/contracts';
import {type KeyboardEvent, type PointerEvent, useCallback, useRef, useState} from 'react';

import {Readout} from '@/features/dashboard/components/data-tip';
import {wholeCents} from '@/features/dashboard/utils/format';
import {formatMonth} from '@/features/dashboard/utils/month';
import {usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import {LINE_HEIGHT, LINE_WIDTH, paceLine} from '../utils/pace-line';

/**
 * The month as one line over the usual one; days still to come are empty. Pointing at it, tapping it or moving along it
 * with the arrow keys reads one day.
 */
export function PaceLine({pace}: {pace: SpendingPace}) {
  const [picked, setPicked] = useState<number | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const release = useCallback(() => setPicked(null), []);
  usePinRelease(picked !== null, area, release);
  const line = paceLine(pace);
  if (!line) return null;

  const {days, spent, usual} = line;
  const rest = Math.max(1, spent.length);
  const at = picked === null ? null : Math.min(days, picked);
  const money = (cents: number) => wholeCents(cents, pace.baseCurrency);
  const month = formatMonth(pace.month, 'MMM');
  const reading = (day: number) => ({
    day: `${day} ${month}`,
    spent: day <= spent.length ? `${money(spent[day - 1])} spent` : null,
    usual: usual && `${money(usual[day - 1])} usual`,
    gap: line.uncovered(day) ? 'No data for this day' : null,
  });
  const {day, ...facts} = reading(at ?? rest);

  const read = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const day = Math.round(((event.clientX - box.left) / box.width) * (days - 1)) + 1;
    setPicked(Math.min(days, Math.max(1, day)));
  };
  const step = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return release();
    const from = at ?? rest;
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      Home: 1,
      End: days,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setPicked(Math.min(days, Math.max(1, to)));
  };

  return (
    <div
      ref={area}
      role='slider'
      tabIndex={0}
      aria-label={`Spending by day in ${formatMonth(pace.month, 'MMMM')}`}
      aria-valuemin={1}
      aria-valuemax={days}
      aria-valuenow={at ?? rest}
      aria-valuetext={[day, ...Object.values(facts)].filter(Boolean).join(', ')}
      data-testid='pace-line'
      className='relative h-20 touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'
      onPointerDown={read}
      onPointerMove={read}
      onPointerCancel={release}
      onPointerLeave={(event) => event.pointerType === 'mouse' && release()}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && setPicked(rest)}
      onBlur={release}
      onKeyDown={step}
    >
      <svg
        aria-hidden='true'
        viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
        preserveAspectRatio='none'
        className='block size-full overflow-visible'
      >
        {line.gaps.map(({from, x, width}) => (
          <rect
            key={from}
            data-testid='pace-gap'
            x={x}
            y='0'
            width={width}
            height={LINE_HEIGHT}
            fill='var(--color-sunk)'
          />
        ))}
        {line.usualPoints && (
          <polyline
            points={line.usualPoints}
            fill='none'
            stroke='var(--color-muted-foreground)'
            strokeOpacity='0.45'
            strokeWidth='1.5'
            strokeDasharray='3 4'
            vectorEffect='non-scaling-stroke'
          />
        )}
        <polyline
          points={line.spentPoints}
          fill='none'
          stroke='var(--color-chart-primary)'
          strokeWidth='2'
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
        />
      </svg>
      {spent.length > 0 && (
        <span
          aria-hidden='true'
          className='pointer-events-none absolute size-2 -translate-1/2 rounded-full bg-chart-primary'
          style={{left: line.left(spent.length), top: line.top(spent[spent.length - 1])}}
        />
      )}
      {usual && (
        <span
          aria-hidden='true'
          className='pointer-events-none absolute right-0 text-caption text-muted-foreground'
          style={{top: `calc(${line.top(usual[days - 6])} + 4px)`}}
        >
          usual
        </span>
      )}
      {at !== null && (
        <div aria-hidden='true' className='pointer-events-none'>
          <span className='absolute inset-y-0 w-px bg-border' style={{left: line.left(at)}} />
          <div
            data-testid='pace-reading'
            className={cn(
              'absolute -top-2 z-10 -translate-y-full whitespace-nowrap',
              at > days / 2 && '-translate-x-full',
            )}
            style={{left: line.left(at)}}
          >
            <Readout>
              <span className='text-muted-foreground'>{day}</span>
              {facts.spent && <span className='numeric font-medium'>{facts.spent}</span>}
              {facts.usual && <span className='numeric text-muted-foreground'>{facts.usual}</span>}
              {facts.gap && <span className='text-muted-foreground'>{facts.gap}</span>}
            </Readout>
          </div>
        </div>
      )}
    </div>
  );
}
