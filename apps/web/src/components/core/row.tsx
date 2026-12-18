import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type RowProps = Omit<ComponentProps<'button'>, 'title'> & {
  leading?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  incoming?: boolean;
  selected?: boolean;
};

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
        'grid min-h-row w-full grid-cols-[minmax(0,1fr)_max-content] items-center gap-row-gap',
        'group/row row-surface cursor-pointer text-left font-text text-row text-ink tabular-nums disabled:cursor-default disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span className='flex min-w-0 items-center gap-3'>
        {leading}
        <span className='min-w-0'>
          <span className='block truncate'>{title}</span>
          {detail && (
            <span className='mt-0.75 block truncate text-detail text-ink-quiet group-[[aria-current=true]:active:enabled]/row:text-ink-soft'>
              {detail}
            </span>
          )}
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
