import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type RowProps = Omit<ComponentProps<'button'>, 'title' | 'value'> & {
  title: ReactNode;
  value?: ReactNode;
  incoming?: boolean;
  selected?: boolean;
  lead?: ReactNode;
  cells?: [ReactNode, ReactNode];
} & ({leading: ReactNode; detail?: ReactNode} | {leading?: undefined; detail?: undefined});

const GRID = {
  plain: 'grid-cols-[minmax(0,1fr)_max-content]',
  lead: 'grid-cols-[max-content_minmax(0,1fr)_max-content]',
  cells: cn(
    'grid-cols-[minmax(0,1fr)_max-content]',
    'wide:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_var(--spacing-amount-narrow)]',
    'roomy:grid-cols-[minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_var(--spacing-amount)]',
  ),
  leadCells: cn(
    'grid-cols-[max-content_minmax(0,1fr)_max-content]',
    'wide:grid-cols-[max-content_minmax(0,1.25fr)_minmax(0,1fr)_var(--spacing-amount-narrow)]',
    'roomy:grid-cols-[max-content_minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_var(--spacing-amount)]',
  ),
};

const LAYOUTS = [
  ['plain', 'cells'],
  ['lead', 'leadCells'],
] as const;

const NARROW = {
  row: 'max-phone:grid-cols-[max-content_minmax(0,1fr)_max-content] max-phone:content-center max-phone:gap-y-0',
  text: 'max-phone:contents',
  mark: 'max-phone:*:first:row-span-2 max-phone:*:first:grid',
  title: 'max-phone:col-start-[-3] max-phone:row-start-1',
  value: 'max-phone:col-start-[-2] max-phone:row-start-1',
  second: 'max-phone:col-[-3/-1] max-phone:row-start-2 max-phone:self-baseline',
  afterLead: 'max-phone:ml-soft-gap max-phone:pl-(--lead-width)',
};

const LINE =
  'grid min-h-row w-full items-center gap-row-gap font-text text-row text-ink tabular-nums';
const VALUE = 'text-right text-amount whitespace-nowrap';

export function RowLine({
  leading,
  title,
  value,
}: {
  leading?: ReactNode;
  title: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className={cn(LINE, GRID.plain)}>
      <span className='flex min-w-0 items-center gap-3'>
        {leading}
        <span className='min-w-0 truncate'>{title}</span>
      </span>
      <span className={VALUE}>{value}</span>
    </div>
  );
}

const CELL =
  'hidden min-w-0 items-center gap-1.75 text-cell text-ink-soft wide:flex [&>span]:min-w-0';

export function Row({
  leading,
  title,
  detail,
  value,
  incoming = false,
  selected = false,
  lead,
  cells,
  className,
  type = 'button',
  ...props
}: RowProps) {
  const layout = LAYOUTS[lead === undefined ? 0 : 1][cells ? 1 : 0];
  return (
    <button
      type={type}
      aria-current={selected || undefined}
      className={cn(
        LINE,
        GRID[layout],
        detail && NARROW.row,
        lead !== undefined && 'min-h-dated-row',
        'group/row row-surface cursor-pointer text-left disabled:cursor-default disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {lead !== undefined && (
        <span
          className={cn(
            'min-w-(--lead-width,auto) text-date whitespace-nowrap text-ink-quiet',
            detail && NARROW.second,
          )}
        >
          {lead}
        </span>
      )}
      <span className={cn('flex min-w-0 items-center gap-3', detail && [NARROW.text, NARROW.mark])}>
        {leading}
        <span className={cn('min-w-0', detail && NARROW.text)}>
          <span className={cn('relative block truncate', detail && NARROW.title)}>{title}</span>
          {detail && (
            <span
              className={cn(
                'mt-0.75 block truncate text-detail text-ink-quiet group-[[aria-current=true]:active:enabled]/row:text-ink-soft',
                NARROW.second,
                lead !== undefined && NARROW.afterLead,
                cells && 'wide:hidden',
              )}
            >
              {detail}
            </span>
          )}
        </span>
      </span>
      {cells && (
        <>
          <span className={cn(CELL, '[&>span]:truncate')}>{cells[0]}</span>
          <span
            className={cn(
              CELL,
              'wide:hidden roomy:flex [&>span]:line-clamp-2 [&>span]:wrap-anywhere',
            )}
          >
            {cells[1]}
          </span>
        </>
      )}
      {value !== undefined && (
        <span
          className={cn(VALUE, detail && NARROW.value, incoming ? 'text-positive' : 'text-ink')}
        >
          {value}
        </span>
      )}
    </button>
  );
}
