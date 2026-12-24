import {Clock} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {COLUMNS, LEAD_COLUMNS} from './row-columns';

type RowProps = Omit<ComponentProps<'button'>, 'title' | 'value'> & {
  title: ReactNode;
  value?: ReactNode;
  incoming?: boolean;
  selected?: boolean;
  lead?: ReactNode;
  cells?: [ReactNode, ReactNode];
} & ({leading: ReactNode; detail?: ReactNode} | {leading?: undefined; detail?: undefined});

const NARROW = {
  row: cn(
    '[--row-inset:calc(var(--row-mark,var(--spacing-mark))+var(--spacing-row-gap))] [--figure-beside:var(--row-inset)]',
    '@max-phone/rows:flex @max-phone/rows:flex-wrap @max-phone/rows:content-center @max-phone/rows:items-baseline @max-phone/rows:gap-y-0 @max-phone/rows:py-1 @max-phone/rows:pl-(--row-inset)',
    '@max-phone/rows:after:order-2 @max-phone/rows:after:basis-full',
  ),
  text: '@max-phone/rows:contents',
  mark: '@max-phone/rows:*:first:absolute @max-phone/rows:*:first:top-1/2 @max-phone/rows:*:first:left-0 @max-phone/rows:*:first:grid @max-phone/rows:*:first:-translate-y-1/2',
  title:
    '@max-phone/rows:flex-1 @max-phone/rows:basis-title-room @max-phone/rows:has-data-pending:basis-title-room-pending',
  value: '@max-phone/rows:order-1 @max-phone/rows:ml-auto',
  lead: '@max-phone/rows:order-3',
  detail: '@max-phone/rows:order-4 @max-phone/rows:min-w-0 @max-phone/rows:flex-1',
  afterLead: '@max-phone/rows:ml-[calc(var(--spacing-soft-gap)-var(--spacing-row-gap))]',
};

export function PendingTitle({children}: {children: ReactNode}) {
  return (
    <span data-pending className='flex flex-wrap items-center gap-x-1.5'>
      <span className='max-w-max min-w-0 flex-1 basis-pending-name truncate'>{children}</span>{' '}
      <span className='flex h-lh max-w-full shrink-0 flex-row-reverse flex-wrap items-center justify-end gap-x-1 overflow-hidden text-detail text-ink-quiet group-[[aria-current=true]:active:enabled]/row:text-ink-soft'>
        Pending
        <Clock aria-hidden className='size-3 icon-stroke' />
      </span>
    </span>
  );
}

const LINE = 'min-h-row w-full items-center gap-x-row-gap font-text text-row text-ink tabular-nums';
const ONE_LINE = 'flex flex-wrap content-center';
const VALUE = 'ml-auto text-right text-amount whitespace-nowrap';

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
    <div className={cn(LINE, ONE_LINE)}>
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
  const {plain, cells: cellColumns} = lead === undefined ? COLUMNS : LEAD_COLUMNS;
  return (
    <button
      type={type}
      aria-current={selected || undefined}
      className={cn(
        LINE,
        detail || cells ? ['grid', cells ? cellColumns : plain, detail && NARROW.row] : ONE_LINE,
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
            detail && NARROW.lead,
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
                NARROW.detail,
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
