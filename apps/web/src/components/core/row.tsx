import {Link, type LinkComponentProps} from '@tanstack/react-router';
import {ChevronRight, Clock} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';
import {COLUMNS, LEAD_COLUMNS} from './row-columns';

type Drawing = {
  title: ReactNode;
  value?: ReactNode;
  secondValue?: ReactNode;
  secondValueGivesWay?: boolean;
  incoming?: boolean;
  leading?: ReactNode;
  detail?: ReactNode;
  lead?: ReactNode;
  cells?: [ReactNode, ReactNode];
  icon?: ReactNode;
  iconTone?: keyof typeof ICON_TONES;
  attention?: boolean;
};

type ListLook = Omit<Drawing, 'icon' | 'iconTone' | 'attention'> &
  ({leading: ReactNode} | {leading?: undefined; detail?: undefined});
type FreeLook = Omit<Drawing, 'lead' | 'cells' | 'secondValue' | 'secondValueGivesWay'>;

type RowProps = Omit<ComponentProps<'button'>, 'title' | 'value'> & {selected?: boolean} & (
    ({look?: 'list'} & ListLook) | ({look: 'wrapped' | 'ruled'} & FreeLook)
  );

type RowLinkProps = Omit<LinkComponentProps<'a'>, 'title' | 'children'> & {selected?: boolean} & (
    ({look: 'list'} & ListLook) | ({look?: 'wrapped' | 'ruled'} & FreeLook)
  );

const ICON_TONES = {
  quiet: 'text-ink-quiet',
  attention: 'text-attention',
  positive: 'text-positive',
} as const;

const NARROW = {
  row: cn(
    '[--row-inset:calc(var(--spacing-mark)+var(--spacing-row-gap))] [--figure-beside:var(--row-inset)]',
    '@max-phone/rows:flex @max-phone/rows:flex-wrap @max-phone/rows:content-center @max-phone/rows:items-baseline @max-phone/rows:gap-y-0 @max-phone/rows:py-1 @max-phone/rows:pl-(--row-inset)',
    '@max-phone/rows:after:order-2 @max-phone/rows:after:basis-full',
  ),
  text: '@max-phone/rows:contents',
  mark: '@max-phone/rows:*:first:absolute @max-phone/rows:*:first:top-1/2 @max-phone/rows:*:first:left-0 @max-phone/rows:*:first:grid @max-phone/rows:*:first:-translate-y-1/2',
  title:
    '@max-phone/rows:flex-1 @max-phone/rows:basis-title-room @max-phone/rows:has-data-pending:basis-title-room-pending',
  value: '@max-phone/rows:order-1 @max-phone/rows:ml-auto',
  values: '@max-phone/rows:contents',
  secondValue: '@max-phone/rows:order-5 @max-phone/rows:mt-0 @max-phone/rows:ml-auto',
  secondValueUnderValue:
    '@max-phone/rows:order-1 @max-phone/rows:mt-0 @max-phone/rows:basis-full @max-phone/rows:text-right',
  lead: '@max-phone/rows:order-3',
  detail: '@max-phone/rows:order-4 @max-phone/rows:min-w-0 @max-phone/rows:flex-1',
  afterLead: '@max-phone/rows:ml-[calc(var(--spacing-soft-gap)-var(--spacing-row-gap))]',
};

export function PendingTitle({children}: {children: ReactNode}) {
  return (
    <span data-pending className='flex flex-wrap items-center gap-x-1.5'>
      <span className='max-w-max min-w-0 flex-1 basis-pending-name truncate'>{children}</span>{' '}
      <span className='flex h-lh max-w-full shrink-0 flex-row-reverse flex-wrap items-center justify-end gap-x-1 overflow-hidden text-detail text-ink-quiet group-[[data-selected]:active:is(:enabled,a)]/row:text-ink-soft'>
        Pending
        <Clock aria-hidden className='size-3 icon-stroke' />
      </span>
    </span>
  );
}

const SECOND_LINE =
  'text-detail text-ink-quiet group-[[data-selected]:active:is(:enabled,a)]/row:text-ink-soft';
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
      <span className='flex min-w-0 items-center gap-row-gap'>
        {leading}
        <span className='min-w-0 truncate'>{title}</span>
      </span>
      <span className={VALUE}>{value}</span>
    </div>
  );
}

const CELL =
  'hidden min-w-0 items-center gap-1.75 text-cell text-ink-soft wide:flex [&>span]:min-w-0';

const FREE = 'flex w-full items-center text-left font-text text-ink';
const FREE_LOOKS = {
  wrapped: 'tabular-nums min-h-row py-1.5 text-row',
  ruled: 'border-t border-rule py-3.5 text-nav-title',
};
const FREE_GAPS = {wrapped: 'gap-x-row-gap', ruled: 'gap-x-3'};

type Drawn = {className: string; children: ReactNode};

function drawList({
  leading,
  title,
  detail,
  value,
  secondValue,
  secondValueGivesWay = false,
  incoming = false,
  lead,
  cells,
}: Drawing): Drawn {
  const {plain, cells: cellColumns} = lead === undefined ? COLUMNS : LEAD_COLUMNS;
  const amount = value !== undefined && (
    <span className={cn(VALUE, detail && NARROW.value, incoming ? 'text-positive' : 'text-ink')}>
      {value}
    </span>
  );
  if (secondValueGivesWay)
    return {
      className: cn(LINE, 'flex py-1'),
      children: (
        <>
          {leading}
          <span className='min-w-0 flex-1'>
            <span className='flex flex-wrap items-baseline justify-between gap-x-row-gap'>
              <span className='relative min-w-0 flex-1 basis-title-room truncate'>{title}</span>
              {amount}
            </span>
            <span
              className={cn(
                'mt-0.75 flex h-lh flex-wrap gap-x-row-gap overflow-hidden *:min-w-0',
                SECOND_LINE,
              )}
            >
              <span>{detail}</span>
              {secondValue && <span className='ml-auto whitespace-nowrap'>{secondValue}</span>}
            </span>
          </span>
        </>
      ),
    };
  return {
    className: cn(
      LINE,
      detail || cells ? ['grid', cells ? cellColumns : plain, detail && NARROW.row] : ONE_LINE,
    ),
    children: (
      <>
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
        <span
          className={cn(
            'flex min-w-0 items-center gap-row-gap',
            detail && [NARROW.text, NARROW.mark],
          )}
        >
          {leading}
          <span className={cn('min-w-0', detail && NARROW.text)}>
            <span className={cn('relative block truncate', detail && NARROW.title)}>{title}</span>
            {detail && (
              <span
                className={cn(
                  'mt-0.75 block truncate',
                  SECOND_LINE,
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
        {secondValue ? (
          <span className={cn('ml-auto flex flex-col items-end', detail && NARROW.values)}>
            {amount}
            <span
              className={cn(
                'mt-0.75 whitespace-nowrap',
                SECOND_LINE,
                detail && (lead === undefined ? NARROW.secondValue : NARROW.secondValueUnderValue),
                cells && 'wide:-mt-px wide:leading-none',
              )}
            >
              {secondValue}
            </span>
          </span>
        ) : (
          amount
        )}
      </>
    ),
  };
}

function drawFree({
  look,
  leading,
  title,
  detail,
  value,
  incoming = false,
  icon,
  iconTone = 'quiet',
  attention = false,
}: Drawing & {look: keyof typeof FREE_LOOKS}): Drawn {
  const gap = FREE_GAPS[look];
  const text = (
    <>
      {leading}
      <span className='min-w-0 flex-1'>
        <span
          className={cn('line-clamp-3 text-pretty wrap-anywhere', attention && 'text-attention')}
        >
          {title}
        </span>
        {detail && (
          <span
            className={cn(
              'block text-pretty wrap-anywhere [&_svg]:mr-1 [&_svg]:inline [&_svg]:size-3.5 [&_svg]:icon-stroke [&_svg]:align-[-0.15em]',
              SECOND_LINE,
              look === 'ruled' ? 'mt-0.5' : 'mt-0.75',
            )}
          >
            {detail}
          </span>
        )}
      </span>
    </>
  );
  const amount = value !== undefined && (
    <span className={cn(VALUE, incoming ? 'text-positive' : 'text-ink')}>{value}</span>
  );
  return {
    className: cn(FREE, FREE_LOOKS[look], gap),
    children: (
      <>
        {amount ? (
          <span className={cn('flex min-w-0 flex-1 flex-wrap items-center', gap)}>
            <span
              className={cn(
                'flex min-w-0 items-center',
                gap,
                leading
                  ? 'flex-[1_1_calc(var(--spacing-title-room)+var(--spacing-mark))]'
                  : 'flex-[1_1_var(--spacing-title-room)]',
              )}
            >
              {text}
            </span>
            {amount}
          </span>
        ) : (
          text
        )}
        {(icon || !amount) && (
          <span
            aria-hidden
            className={cn(
              'flex shrink-0 [&_svg]:size-4.25 [&_svg]:icon-stroke',
              ICON_TONES[iconTone],
            )}
          >
            {icon ?? <ChevronRight />}
          </span>
        )}
      </>
    ),
  };
}

function draw<Rest>({
  look,
  leading,
  title,
  detail,
  value,
  secondValue,
  secondValueGivesWay,
  incoming,
  lead,
  cells,
  icon,
  iconTone,
  attention,
  className,
  ...rest
}: Drawing & {look: 'list' | keyof typeof FREE_LOOKS; className?: string} & Rest) {
  const parts = {
    title,
    value,
    secondValue,
    secondValueGivesWay,
    incoming,
    leading,
    detail,
    lead,
    cells,
    icon,
    iconTone,
    attention,
  };
  const drawn = look === 'list' ? drawList(parts) : drawFree({look, ...parts});
  return {
    className: cn(
      drawn.className,
      'group/row row-surface text-left disabled:opacity-50',
      className,
    ),
    children: drawn.children,
    rest,
  };
}

export function Row({look = 'list', selected = false, type = 'button', ...props}: RowProps) {
  const {className, children, rest} = draw({look, ...props});
  return (
    <button
      type={type}
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      className={className}
      {...rest}
    >
      {children}
    </button>
  );
}

export function RowLink({look = 'wrapped', selected = false, ...props}: RowLinkProps) {
  const {className, children, rest} = draw({look, ...props});
  return (
    <Link
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      className={className}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function RuledRowBones() {
  return (
    <div className={cn(FREE, FREE_LOOKS.ruled, FREE_GAPS.ruled)}>
      <span>
        <WordBone className='w-32' />
        <WordBone className='mt-0.5 w-40 text-detail' />
      </span>
    </div>
  );
}
