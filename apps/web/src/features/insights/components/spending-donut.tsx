import {isBankTransactionCategory} from '@wisp/contracts';
import {type FocusEvent, type MouseEvent, type PointerEvent, useRef} from 'react';

import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {wholeCents} from '@/features/dashboard/utils/format';
import {cn} from '@/utils/cn';

import {type CategorySlice, OTHER_SLICE, shareLabel} from '../utils/category-slices';
import {SpendingChange} from './spending-change';

const RADIUS = 42;
const WIDTH = 11;
const ACTIVE_WIDTH = 13;
const AROUND = 2 * Math.PI * RADIUS;
const GAP = 1.6;
const MIN_ARC = 0.5;

function sliceColor(key: string) {
  if (key === OTHER_SLICE) return 'var(--color-faint)';
  return isBankTransactionCategory(key)
    ? BANK_TRANSACTION_CATEGORY_META[key].color
    : 'var(--color-chart-secondary)';
}

export function SpendingDonut({
  slices,
  currency,
  active,
  onActive,
  biggest,
  hrefOf,
  onOpen,
}: {
  slices: CategorySlice[];
  currency: string | null;
  /** The slice shown in the centre; `biggest` stands there without one. */
  active: string | null;
  onActive: (key: string | null) => void;
  biggest: {label: string; cents: number} | null;
  hrefOf: (category: string) => string;
  onOpen: (category: string) => void;
}) {
  const shown = slices.find(({key}) => key === active);
  const starts = slices.map((_, index) =>
    slices.slice(0, index).reduce((sum, {share}) => sum + share * AROUND, 0),
  );
  return (
    <div className='relative aspect-square w-full'>
      <svg
        viewBox='0 0 100 100'
        role='group'
        aria-label='Share by category'
        className='size-full -rotate-90'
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
      <div
        aria-hidden='true'
        data-testid='donut-centre'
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

/** One category's arc, a link like its row. The arc of the rest has no page of its own, so it only shows itself. */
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
  slice: CategorySlice;
  label: string;
  start: number;
  gap: number;
  /** Undefined while no slice is shown. */
  active: boolean | undefined;
  onActive: (key: string | null) => void;
  href: string | undefined;
  onOpen: () => void;
}) {
  // A tap also focuses the slice before its click, so what was shown has to be read as the finger lands.
  const tap = useRef<{shown: boolean} | null>(null);
  const arc = Math.max(MIN_ARC, slice.share * AROUND - gap);
  const circle = (
    <circle
      cx='50'
      cy='50'
      r={RADIUS}
      fill='none'
      stroke={sliceColor(slice.key)}
      strokeWidth={active ? ACTIVE_WIDTH : WIDTH}
      strokeDasharray={`${arc} ${AROUND - arc}`}
      strokeDashoffset={-start}
      className={cn(
        'transition-[opacity,stroke-width] duration-150 motion-reduce:transition-none',
        active === false && 'opacity-30',
      )}
    />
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
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen();
      }}
    >
      {circle}
    </a>
  );
}
