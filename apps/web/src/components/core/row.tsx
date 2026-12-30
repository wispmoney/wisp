import {Checkbox as BaseCheckbox} from '@base-ui/react/checkbox';
import {Link, type LinkComponentProps} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import type {OpensDetails} from '@/utils/details-address';

import {Tick} from './choice';
import {FittingText, type FittingTexts} from './fitting-text';
import {LineBone, WordBone} from './line-bone';
import {CELLS_ROW, COLUMNS, LEAD_COLUMNS, NARROW, ROW_ROOM, WAY_ROOM} from './row-columns';
import {useMeasured, widthOf} from './use-measured';

type Drawing = {
  title: ReactNode;
  wholeTitle?: boolean;
  value?: ReactNode;
  secondValue?: ReactNode;
  wholeSecondValue?: ReactNode;
  incoming?: boolean;
  leading?: ReactNode;
  detail?: ReactNode;
  signs?: ReactNode;
  keepsDetail?: boolean;
  lead?: ReactNode;
  cells?: [ReactNode, ReactNode];
  icon?: ReactNode;
  iconTone?: keyof typeof ICON_TONES;
  attention?: boolean;
  titleRef?: Ref<HTMLSpanElement>;
  hidesSecondValue?: boolean;
  secondValueUnder?: boolean;
};

type Given = Omit<
  Drawing,
  | 'wholeTitle'
  | 'titleRef'
  | 'hidesSecondValue'
  | 'secondValueUnder'
  | 'wholeSecondValue'
  | 'keepsDetail'
>;
type ListLook = Omit<Given, 'icon' | 'iconTone' | 'attention'> &
  ({leading: ReactNode} | {leading?: undefined; detail?: undefined});
export type RowDetail =
  | {detail?: ReactNode; wholeDetail?: undefined; wrappingDetail?: undefined}
  | {detail?: undefined; wholeDetail: FittingTexts; wrappingDetail?: undefined}
  | {detail?: undefined; wholeDetail?: undefined; wrappingDetail: FittingTexts};
type FreeLook = Omit<Given, 'lead' | 'cells' | 'signs' | 'secondValue'>;

type RowProps = Omit<ComponentProps<'button'>, 'title' | 'value'> & {
  selected?: boolean;
  action?: boolean;
} & (
    | ({look?: 'list'} & ListLook & RowDetail)
    | ({
        look: 'wrapped' | 'ruled' | 'way' | 'place';
        wholeDetail?: undefined;
        wrappingDetail?: undefined;
        secondValue?: undefined;
      } & FreeLook)
  );

type RowLinkProps = Omit<LinkComponentProps<'a'>, 'title' | 'children'> &
  OpensDetails & {selected?: boolean} & (
    | ({look: 'list'; wholeSecondValue?: ReactNode; keepsDetail?: boolean} & ListLook)
    | ({
        look?: 'wrapped' | 'ruled' | 'place';
        wholeSecondValue?: undefined;
        keepsDetail?: undefined;
      } & FreeLook)
  );

const ICON_TONES = {
  quiet: 'text-ink-quiet',
  negative: 'text-negative',
  positive: 'text-positive',
} as const;

const SECOND_LINE =
  'text-detail text-ink-quiet group-[[data-selected]:active:is(:enabled,a)]/row:text-ink-soft';

const LINE = cn(
  'min-h-row w-full items-center gap-x-row-gap font-text text-row text-ink tabular-nums',
  ROW_ROOM,
);
const ONE_LINE = 'flex flex-wrap content-center';
const VALUE = 'ml-auto text-right text-amount whitespace-nowrap';

export function RowLine({
  look = 'list',
  leading,
  title,
  detail,
  value,
  over,
  wholeTitle,
}: {
  look?: 'list' | 'wrapped' | 'ruled' | 'way';
  leading?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  over?: ReactNode;
  wholeTitle?: boolean;
}) {
  if (look !== 'list') {
    const icon = look !== 'wrapped' && <ChevronRight className='invisible' />;
    const line = drawFree({look, leading, title, detail, value, icon, wholeTitle});
    if (!over) return <div {...line} />;
    return (
      <div
        className={cn(
          'grid grid-cols-1 items-center font-text text-ink *:col-start-1 *:row-start-1',
          FREE_LOOKS[look],
        )}
      >
        <span aria-hidden className={cn('invisible flex items-center', FREE_GAPS[look])}>
          {line.children}
        </span>
        {leading ? (
          <span className={cn('flex min-w-0 items-center', FREE_GAPS[look])}>
            {leading}
            <span className='min-w-0 flex-1'>{over}</span>
          </span>
        ) : (
          over
        )}
      </div>
    );
  }
  return (
    <div className={cn(LINE, ONE_LINE)}>
      <span className='flex min-w-0 items-center gap-row-gap'>
        {leading}
        <span className='min-w-0'>
          <span className='block truncate clip-room'>{title}</span>
          {detail && (
            <span className='mt-0.75 block truncate clip-room text-detail text-ink-quiet'>
              {detail}
            </span>
          )}
        </span>
      </span>
      <span className={VALUE}>{value}</span>
    </div>
  );
}

const CELL =
  'hidden min-w-0 items-center gap-1.75 text-cell text-ink-soft wide:flex [&>span]:min-w-0';

const FREE = 'flex w-full items-center text-left font-text text-ink';
const FREE_LOOKS = {
  wrapped: cn('min-h-row text-row tabular-nums', ROW_ROOM),
  ruled: 'border-t border-rule py-3.5 text-nav-title',
  way: cn('relative way-rule text-nav-title', WAY_ROOM),
  place: cn(
    'min-h-13.5 py-2 text-nav-title wide:min-h-touch wide:py-1.5 wide:pointer-fine:min-h-10.5 aria-[current=page]:text-action',
    '[&>svg]:size-4.5 [&>svg]:shrink-0 [&>svg]:icon-stroke [&>svg]:text-ink-soft aria-[current=page]:[&>svg]:text-action',
  ),
};
const FREE_GAPS = {
  wrapped: 'gap-x-row-gap',
  ruled: 'gap-x-3',
  way: 'gap-x-3.5',
  place: 'gap-x-3.5 wide:gap-x-3',
};

type Drawn = {className: string; children: ReactNode};

function drawList({
  leading,
  title,
  signs,
  detail,
  value,
  secondValue,
  wholeSecondValue,
  keepsDetail = false,
  incoming = false,
  lead,
  cells,
  titleRef,
  hidesSecondValue = false,
  secondValueUnder = lead !== undefined,
}: Drawing): Drawn {
  const {plain} = lead === undefined ? COLUMNS : LEAD_COLUMNS;
  const hasSecondCell = lead === undefined || Boolean(cells?.[1]);
  const cellColumns =
    lead === undefined ? COLUMNS.cells : LEAD_COLUMNS[hasSecondCell ? 'cells' : 'cell'];
  const hasSecondLine = Boolean(detail ?? wholeSecondValue);
  const amount = value !== undefined && (
    <span
      data-value
      className={cn(VALUE, hasSecondLine && NARROW.value, incoming ? 'text-positive' : 'text-ink')}
    >
      {value}
    </span>
  );
  return {
    className: cn(
      LINE,
      hasSecondLine || cells || lead !== undefined
        ? [
            'grid',
            cells ? cellColumns : plain,
            (cells || lead !== undefined) && CELLS_ROW,
            hasSecondLine && [NARROW.row, leading && NARROW.besideMark],
          ]
        : ONE_LINE,
    ),
    children: (
      <>
        {lead !== undefined && (
          <span
            className={cn(
              'min-w-(--lead-width,auto) text-date whitespace-nowrap text-ink-quiet',
              hasSecondLine && NARROW.lead,
            )}
          >
            {lead}
          </span>
        )}
        <span
          className={cn(
            'flex min-w-0 items-center gap-row-gap',
            hasSecondLine && [NARROW.text, leading && NARROW.mark],
          )}
        >
          {leading}
          <span
            className={cn(
              'min-w-0',
              hasSecondLine && ['flex-1', NARROW.text],
              signs && 'wide:flex wide:flex-wrap wide:items-center wide:gap-x-2.5 wide:gap-y-0.75',
            )}
          >
            <span
              ref={titleRef}
              className={cn(
                'relative block min-w-0 truncate clip-room',
                hasSecondLine && NARROW.title,
              )}
            >
              {title}
            </span>
            {signs && (
              <span className={cn('hidden max-w-full min-w-0 wide:flex', SECOND_LINE)}>
                {signs}
              </span>
            )}
            {detail && (
              <span
                className={cn(
                  'mt-0.75 block',
                  keepsDetail ? 'whitespace-nowrap' : 'truncate clip-room',
                  SECOND_LINE,
                  NARROW.detail,
                  !wholeSecondValue && NARROW.detailTakesRoom,
                  lead !== undefined && NARROW.afterLead,
                  (cells || signs) && 'wide:hidden',
                )}
              >
                {detail}
              </span>
            )}
          </span>
        </span>
        {cells && (
          <>
            <span className={cn(CELL, '[&>span]:truncate [&>span]:clip-room')}>{cells[0]}</span>
            {hasSecondCell && (
              <span
                className={cn(
                  CELL,
                  '[&>span]:line-clamp-2 [&>span]:clip-room [&>span]:wrap-anywhere',
                  lead === undefined ? 'wide:hidden roomy:flex' : 'overflow-hidden',
                )}
              >
                {cells[1]}
              </span>
            )}
          </>
        )}
        {secondValue ? (
          <span className={cn('ml-auto flex flex-col items-end', hasSecondLine && NARROW.values)}>
            {amount}
            <span
              className={cn(
                SECOND_LINE,
                hidesSecondValue
                  ? 'sr-only'
                  : [
                      'mt-0.75 whitespace-nowrap',
                      detail &&
                        (secondValueUnder ? NARROW.secondValueUnderValue : NARROW.secondValue),
                      cells && 'wide:-mt-px wide:leading-none',
                    ],
              )}
            >
              <span data-second-value className='inline-block'>
                {secondValue}
              </span>
            </span>
          </span>
        ) : (
          amount
        )}
        {wholeSecondValue && (
          <span className={cn(SECOND_LINE, NARROW.wholeSecondValue)}>{wholeSecondValue}</span>
        )}
      </>
    ),
  };
}

function drawFree({
  look,
  leading,
  title,
  wholeTitle = look === 'place',
  detail,
  value,
  incoming = false,
  icon,
  iconTone = 'quiet',
  attention = false,
}: Drawing & {look: keyof typeof FREE_LOOKS}): Drawn {
  const gap = FREE_GAPS[look];
  const titleBeside =
    look === 'wrapped' && typeof title === 'string'
      ? {flexBasis: `max(var(--spacing-title-room), ${Math.ceil(title.length / 2)}ch)`}
      : undefined;
  const text = (
    <>
      {leading}
      <span className='min-w-0 flex-1'>
        <span
          className={cn(
            wholeTitle ? 'block' : 'line-clamp-3',
            'text-pretty wrap-anywhere',
            attention && 'text-attention',
          )}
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
    <span
      data-value
      className={cn(
        VALUE,
        'wrap-anywhere whitespace-normal',
        incoming ? 'text-positive' : 'text-ink',
      )}
    >
      {value}
    </span>
  );
  return {
    className: cn(FREE, FREE_LOOKS[look], gap),
    children: (
      <>
        {amount ? (
          <span className={cn('flex min-w-0 flex-1 flex-wrap items-center', gap)}>
            <span
              style={leading ? undefined : titleBeside}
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
              look === 'place' && 'wide:hidden',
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
  wholeTitle,
  signs,
  detail,
  value,
  secondValue,
  wholeSecondValue,
  keepsDetail,
  incoming,
  lead,
  cells,
  icon,
  iconTone,
  attention,
  titleRef,
  hidesSecondValue,
  secondValueUnder,
  className,
  ...rest
}: Drawing & {look: 'list' | keyof typeof FREE_LOOKS; className?: string} & Rest) {
  const parts = {
    title,
    wholeTitle,
    signs,
    value,
    secondValue,
    wholeSecondValue,
    keepsDetail,
    incoming,
    leading,
    detail,
    lead,
    cells,
    icon,
    iconTone,
    attention,
    titleRef,
    hidesSecondValue,
    secondValueUnder,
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

function useDetailRoom(
  {wholeDetail, wrappingDetail}: {wholeDetail?: FittingTexts; wrappingDetail?: FittingTexts},
  hasSecondValue: boolean,
) {
  const texts = wholeDetail ?? wrappingDetail;
  const titleRef = useRef<HTMLSpanElement>(null);
  const [isFolded, setFolded] = useState(false);
  const [isSecondBeside, setSecondBeside] = useState(true);
  useMeasured(
    titleRef,
    texts ? [hasSecondValue, ...texts.map(({text}) => text)].join('\n') : null,
    (title) => {
      const row = title.closest('button')!;
      return [row, ...row.querySelectorAll('[data-text], [data-value], [data-second-value]')];
    },
    (title, [row, ...parts]) => {
      const widthIn = (part: string) => {
        const found = parts.find((one) => one.matches(part));
        return found ? widthOf(found) : 0;
      };
      const gap = parseFloat(getComputedStyle(row).columnGap);
      const room = row.getBoundingClientRect().right - title.getBoundingClientRect().left - gap;
      const candidates = parts.filter((one) => one.matches('[data-text]')).map(widthOf);
      const detail = candidates[wholeDetail ? 0 : candidates.length - 1];
      if (detail === undefined) return;
      const second = widthIn('[data-second-value]');
      const isBeside = detail + second <= room;
      setSecondBeside(isBeside);
      setFolded(detail + Math.max(widthIn('[data-value]'), isBeside ? second : 0) > room);
    },
  );
  return texts
    ? {
        titleRef,
        ...(wholeDetail
          ? {hidesSecondValue: !isSecondBeside}
          : {secondValueUnder: !isSecondBeside}),
        detail: <FittingText wraps={!wholeDetail} texts={texts} />,
        'data-folded': isFolded || undefined,
      }
    : undefined;
}

export function Row({
  look = 'list',
  selected = false,
  action = false,
  type = 'button',
  wholeDetail,
  wrappingDetail,
  ...props
}: RowProps) {
  const kept = useDetailRoom({wholeDetail, wrappingDetail}, Boolean(props.secondValue));
  const {className, children, rest} = draw({look, ...props, ...kept});
  return (
    <button
      type={type}
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      className={cn(className, action && 'text-action')}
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
      data-folded={props.wholeSecondValue ? true : undefined}
      className={className}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function RowShape({look = 'list', ...parts}: Drawing & {look?: 'list' | 'wrapped'}) {
  const {className, children} = look === 'list' ? drawList(parts) : drawFree({look, ...parts});
  return <div className={cn('**:text-transparent', className)}>{children}</div>;
}

type RowCheckboxProps = {[data: `data-${string}`]: string | undefined} & {
  checked: boolean;
  mixed?: boolean;
  onCheckedChange: (checked: boolean) => void;
  busy?: boolean;
  isPartOfAbove?: boolean;
  title: ReactNode;
  detail: ReactNode;
  value?: ReactNode;
  incoming?: boolean;
};

export function RowCheckbox({
  checked,
  mixed = false,
  onCheckedChange,
  busy = false,
  isPartOfAbove = false,
  title,
  detail,
  value,
  incoming,
  ...props
}: RowCheckboxProps) {
  const {className, children} = draw({
    look: 'wrapped',
    leading: <Tick checked={checked} mixed={mixed} at='start' />,
    title,
    wholeTitle: true,
    detail,
    value: value ?? null,
    incoming,
  });
  return (
    <BaseCheckbox.Root
      checked={checked}
      indeterminate={mixed}
      onCheckedChange={(next: boolean) => !busy && onCheckedChange(next)}
      aria-disabled={busy || undefined}
      nativeButton
      render={<button type='button' />}
      className={cn(className, isPartOfAbove && 'pl-8', busy && 'opacity-50')}
      {...props}
    >
      {children}
    </BaseCheckbox.Root>
  );
}

export function RowCheckboxBones({count}: {count: number}) {
  return (
    <ul aria-hidden className='divide-y divide-rule'>
      {Array.from({length: count}, (_, index) => (
        <li key={index}>
          <RowShape
            look='wrapped'
            leading={<LineBone className='size-check rounded-check' />}
            title={<WordBone className='w-40' />}
            detail={<WordBone className='w-16' />}
            value={<WordBone className='w-14' />}
          />
        </li>
      ))}
    </ul>
  );
}
