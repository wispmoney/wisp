import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type RowProps = Omit<ComponentProps<'button'>, 'title'> & {
  /** Usually a `Mark`. */
  leading?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** The amount or value on the right, already formatted. */
  value?: ReactNode;
  /** Money coming in: the value takes the positive colour. */
  incoming?: boolean;
  /** The row whose details are open. */
  selected?: boolean;
};

export const ROW_GRID =
  'grid min-h-row grid-cols-[minmax(0,1fr)_max-content] items-center gap-3 wide:gap-2.75';
export const ROW_LEAD = 'flex min-w-0 items-center gap-3';

export function Row({
  leading,
  title,
  detail,
  value,
  incoming = false,
  selected = false,
  className,
  type = 'button',
  ...props
}: RowProps) {
  return (
    <button
      type={type}
      aria-current={selected || undefined}
      className={cn(
        ROW_GRID,
        'w-full row-surface text-left font-text text-row text-ink tabular-nums focus-visible:focus-outline',
        className,
      )}
      {...props}
    >
      <span className={ROW_LEAD}>
        {leading}
        <span className='min-w-0'>
          <span className='block truncate'>{title}</span>
          {detail && <span className='block truncate text-detail text-ink-quiet'>{detail}</span>}
        </span>
      </span>
      {value !== undefined && (
        <span
          className={cn(
            'text-right text-amount whitespace-nowrap',
            incoming ? 'text-positive' : 'text-ink',
          )}
        >
          {value}
        </span>
      )}
    </button>
  );
}
