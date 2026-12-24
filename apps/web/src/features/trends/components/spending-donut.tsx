import {type FocusEvent, type MouseEvent, type PointerEvent, useRef} from 'react';

import {CHART_TOUCH_AREA, useChartTouch} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';
import {signed, wholeCents} from '@/utils/format';
import {opensNewTab} from '@/utils/opens-new-tab';

import {OTHER_SLICE, type SpendingSlice, shareLabel} from '../utils/spending-slices';
import {SpendingChange} from './spending-change';

export const RADIUS = 42;
export const WIDTH = 11;
const ACTIVE_WIDTH = 13;
const AROUND = 2 * Math.PI * RADIUS;
const GAP = 1.6;
const MIN_ARC = 0.5;
const TOUCH_WIDTH = 21.5;

function turnAt(area: HTMLElement, x: number, y: number) {
  const {left, top, width, height} = area.getBoundingClientRect();
  const right = (x - left) / width - 0.5;
  const down = (y - top) / height - 0.5;
  const radius = Math.hypot(right, down) * 100;
  if (radius < RADIUS - TOUCH_WIDTH / 2) return null;
  const turn = (Math.atan2(right, -down) / (2 * Math.PI) + 1) % 1;
  return {turn, onRing: radius <= RADIUS + TOUCH_WIDTH / 2};
}

export function SpendingDonut({
  name,
  slices,
  currency,
  active,
  onActive,
  biggest,
  hrefOf,
  onOpen,
}: {
  name: string;
  slices: SpendingSlice[];
  currency: string | null;
  active: string | null;
  onActive: (key: string | null) => void;
  biggest: {label: string; cents: number} | null;
  hrefOf: (key: string) => string;
  onOpen: (key: string) => void;
}) {
  const shown = slices.find(({key}) => key === active);
  const starts = slices.map((_, index) =>
    slices.slice(0, index).reduce((sum, {share}) => sum + share * AROUND, 0),
  );
  const {ref, handlers} = useChartTouch({
    show: (area, x, y) => {
      const place = turnAt(area!, x, y);
      if (!place) return false;
      onActive(slices[starts.filter((start) => start <= place.turn * AROUND).length - 1].key);
      return true;
    },
    canStartAt: (area, x, y) => turnAt(area, x, y)?.onRing ?? true,
    followsEveryWay: true,
  });
  return (
    <div
      ref={ref}
      {...handlers}
      className={cn(
        CHART_TOUCH_AREA,
        'relative aspect-square w-full rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
      )}
    >
      <svg
        viewBox='0 0 100 100'
        role='group'
        aria-label={name}
        className='size-full -rotate-90 overflow-visible'
      >
        <circle
          cx='50'
          cy='50'
          r={RADIUS}
          fill='none'
          stroke='var(--color-sunk)'
          strokeWidth={WIDTH}
        />
        {slices.map((slice, index) => (
          <Slice
            key={slice.key}
            slice={slice}
            label={`${slice.label}, ${wholeCents(slice.cents, currency)}, ${shareLabel(slice.share)}`}
            start={starts[index]}
            gap={slices.length > 1 ? GAP : 0}
            active={shown && shown.key === slice.key}
            onActive={onActive}
            href={slice.key === OTHER_SLICE ? undefined : hrefOf(slice.key)}
            onOpen={() => onOpen(slice.key)}
          />
        ))}
      </svg>
      {biggest && (
        <p className='sr-only'>
          Biggest change: {biggest.label}, {signed(biggest.cents, currency)}
        </p>
      )}
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 grid grid-cols-1 place-content-center px-[18%] text-center'
      >
        {shown ? (
          <>
            <span className='truncate text-caption text-muted-foreground'>{shown.label}</span>
            <span className='numeric text-body font-semibold'>
              {wholeCents(shown.cents, currency)}
            </span>
            <span className='numeric text-caption text-muted-foreground'>
              {shareLabel(shown.share)}
            </span>
          </>
        ) : (
          biggest && (
            <>
              <span className='text-caption text-muted-foreground'>Biggest change</span>
              <span className='truncate text-body-small'>{biggest.label}</span>
              <span className='numeric text-body font-semibold'>
                <SpendingChange cents={biggest.cents} currency={currency} />
              </span>
            </>
          )
        )}
      </div>
    </div>
  );
}

// Chrome: outlines a focused SVG path's bounding box, not its shape.
function Slice({
  slice,
  label,
  start,
  gap,
  active,
  onActive,
  href,
  onOpen,
}: {
  slice: SpendingSlice;
  label: string;
  start: number;
  gap: number;
  active: boolean | undefined;
  onActive: (key: string | null) => void;
  href: string | undefined;
  onOpen: () => void;
}) {
  // Chrome: a tap focuses an element before its click.
  const tap = useRef<{shown: boolean} | null>(null);
  const arc = Math.max(MIN_ARC, slice.share * AROUND - gap);
  const dashes = {strokeDasharray: `${arc} ${AROUND - arc}`, strokeDashoffset: -start};
  const circle = (
    <>
      <circle
        cx='50'
        cy='50'
        r={RADIUS}
        fill='none'
        stroke='transparent'
        strokeWidth={TOUCH_WIDTH}
        className='pointer-fine:hidden'
        {...dashes}
      />
      <circle
        cx='50'
        cy='50'
        r={RADIUS}
        fill='none'
        stroke={slice.color}
        strokeWidth={active ? ACTIVE_WIDTH : WIDTH}
        {...dashes}
        className={cn(
          'transition-[opacity,stroke-width] duration-150 motion-reduce:transition-none',
          active === false && 'opacity-30',
        )}
      />
    </>
  );
  const events = {
    onPointerDown: (event: PointerEvent) => {
      tap.current = event.pointerType === 'mouse' ? null : {shown: active === true};
    },
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') onActive(slice.key);
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') onActive(null);
    },
    onFocus: () => onActive(slice.key),
    onBlur: (event: FocusEvent) => {
      if (event.relatedTarget) onActive(null);
    },
  };
  if (href === undefined)
    return (
      <g
        role='img'
        aria-label={label}
        tabIndex={0}
        className='outline-none'
        onClick={() => onActive(slice.key)}
        {...events}
      >
        {circle}
      </g>
    );
  return (
    <a
      href={href}
      aria-label={label}
      className='outline-none'
      {...events}
      onClick={(event: MouseEvent) => {
        const firstTap = tap.current?.shown === false && event.detail > 0;
        tap.current = null;
        if (firstTap) {
          event.preventDefault();
          onActive(slice.key);
          return;
        }
        if (opensNewTab(event)) return;
        event.preventDefault();
        onOpen();
      }}
    >
      {circle}
    </a>
  );
}
