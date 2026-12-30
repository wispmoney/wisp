import {Fragment, type MouseEvent, type ReactNode, useId} from 'react';

import {cn} from '@/utils/cn';

import {HoldRoom} from './hold-room';
import {WordBone} from './line-bone';

const ROW =
  'flex min-h-property w-full flex-wrap content-center items-center gap-x-2 py-property-room text-left font-text wide:pointer-fine:min-h-property-wide';
const LABEL = 'max-w-full shrink-0 text-property wrap-anywhere text-ink-quiet';
const WHOLE_WORDS = {
  row: 'items-baseline gap-y-0.5',
  label: 'min-w-0 flex-[1_1_min-content] wrap-break-word',
  value: 'ml-auto flex-none',
};
const VALUE =
  'flex min-w-0 grow basis-[min-content] items-center justify-end gap-1.5 text-right text-property-value wrap-break-word';

const SIGNED_AMOUNT = /^[-−+][^ ]*\d/;

function WholeAmounts({children}: {children: ReactNode}) {
  if (typeof children !== 'string') return children;
  return children.split(' ').map((word, index) => (
    <Fragment key={index}>
      {index > 0 && ' '}
      {SIGNED_AMOUNT.test(word) ? <span className='whitespace-nowrap'>{word}</span> : word}
    </Fragment>
  ));
}

const FIRST_WORD_MARK_ROOM = {
  cell: 'pl-[calc(var(--spacing-cell-mark)+--spacing(1.5))]',
  icon: 'pl-5.5',
} as const;

function FirstWordMark({children}: {children: ReactNode}) {
  return (
    <span className='relative'>
      <span className='absolute top-1/2 right-0 flex -translate-y-1/2 pr-1.5'>{children}</span>
    </span>
  );
}

type SaveState = 'idle' | 'saving' | 'saved';

const PRESSED_VALUE = {
  text: cn(VALUE, 'text-action underline decoration-action/25 underline-offset-4'),
  labels: 'ml-auto flex max-w-full min-w-0 flex-wrap gap-1',
  note: 'ml-auto flex max-w-full min-w-0 items-start gap-1.5 text-left text-property-value font-normal text-action',
} as const;

type Data = {[data: `data-${string}`]: string | undefined};

type PropertyRowProps = Data & {
  label: ReactNode;
  mark?: ReactNode;
  markSize?: keyof typeof FIRST_WORD_MARK_ROOM;
  oneLine?: boolean;
} & (
    | {
        loading: true;
        value?: undefined;
        onClick?: undefined;
        look?: undefined;
        busy?: undefined;
        action?: undefined;
        labelWraps?: undefined;
        top?: undefined;
      }
    | {
        loading?: false;
        value: ReactNode;
        onClick: (event: MouseEvent<HTMLButtonElement>) => void;
        look?: keyof typeof PRESSED_VALUE;
        busy?: boolean;
        action?: undefined;
        labelWraps?: undefined;
        top?: undefined;
      }
    | {
        loading?: false;
        value: ReactNode;
        onClick?: undefined;
        look?: undefined;
        busy?: undefined;
        action?: ReactNode;
        labelWraps?: boolean;
        top?: boolean;
      }
  );

const TOP = 'items-baseline py-2.5';
const TALL = '-my-property-room';
const DETAILED =
  'min-h-property-detailed flex-nowrap wide:pointer-fine:min-h-property-detailed folded-row:flex-col folded-row:items-stretch folded-row:gap-1.5 folded-row:py-2.5';
const UNDER_LABEL = 'gap-y-[calc(var(--spacing-property-room)+--spacing(1.5))]';

function SaveNote({state}: {state: SaveState}) {
  return (
    <span className='grid text-detail text-ink-quiet *:col-start-1 *:row-start-1'>
      <span aria-hidden className='invisible'>
        Saving…
      </span>
      <span role='status'>
        {state === 'saving' && 'Saving…'}
        {state === 'saved' && 'Saved'}
      </span>
    </span>
  );
}

export function PropertyRow({
  label,
  value,
  mark,
  markSize = 'cell',
  labelWraps = false,
  oneLine = false,
  loading = false,
  onClick,
  look = 'text',
  busy = false,
  action,
  top = false,
  ...data
}: PropertyRowProps) {
  const isMarkInWords = Boolean(mark) && look === 'text' && !oneLine;
  const shown = loading ? (
    <>
      {mark}
      <WordBone className='w-20' />
    </>
  ) : (
    <>
      {!isMarkInWords && mark}
      {look === 'labels' ? (
        value
      ) : (
        <span
          className={cn(
            oneLine ? 'w-0 grow truncate' : 'min-w-0',
            look === 'note' && 'line-clamp-3 wrap-anywhere whitespace-pre-line',
            isMarkInWords && FIRST_WORD_MARK_ROOM[markSize],
          )}
        >
          {isMarkInWords && <FirstWordMark>{mark}</FirstWordMark>}
          <WholeAmounts>{value}</WholeAmounts>
        </span>
      )}
    </>
  );
  if (onClick)
    return (
      <button
        type='button'
        aria-disabled={busy || undefined}
        data-property
        onClick={busy ? undefined : onClick}
        className={cn('row-surface', ROW, look !== 'text' && 'gap-y-1.5')}
        {...data}
      >
        <span className={LABEL}>{label}</span>
        <span className={PRESSED_VALUE[look]}>{shown}</span>
      </button>
    );
  return (
    <dl
      className={cn(
        ROW,
        labelWraps && WHOLE_WORDS.row,
        action && 'gap-y-property-room',
        top && TOP,
      )}
      {...data}
    >
      <dt className={cn(LABEL, labelWraps && WHOLE_WORDS.label)}>{label}</dt>
      <dd className={cn(VALUE, 'text-ink', labelWraps && WHOLE_WORDS.value)}>
        {shown}
        {action && (
          <span className={cn('flex shrink-0 pl-1.5', TALL, 'wide:pointer-coarse:-my-0.5')}>
            {action}
          </span>
        )}
      </dd>
    </dl>
  );
}

export function SteadyPropertyRow({
  label,
  value,
  longest,
  loading = false,
}: {
  label: string;
  value?: ReactNode;
  longest?: ReactNode;
  loading?: boolean;
}) {
  return (
    <HoldRoom room={longest ? [<PropertyRow key='longest' label={label} value={longest} />] : []}>
      <div className='flex h-full items-center'>
        {loading ? (
          <PropertyRow loading label={<WordBone className='w-20' />} />
        ) : (
          <PropertyRow label={label} value={value} />
        )}
      </div>
    </HoldRoom>
  );
}

export function PropertyControl({
  label,
  detail,
  control,
  controlId,
  saveState,
  top = false,
  stacksOnPhone = false,
  ...data
}: Data & {
  label: ReactNode;
  detail?: ReactNode;
  control: ReactNode;
  controlId?: string;
  saveState?: SaveState;
  top?: boolean;
  stacksOnPhone?: boolean;
}) {
  const labelId = useId();
  const Label = controlId ? 'label' : 'span';
  return (
    <div
      data-property-control
      role={controlId ? undefined : 'group'}
      aria-labelledby={controlId ? undefined : labelId}
      className={cn(
        ROW,
        detail === undefined ? UNDER_LABEL : DETAILED,
        top && TOP,
        stacksOnPhone &&
          'max-wide:flex-col max-wide:flex-nowrap max-wide:items-stretch max-wide:gap-1.5 max-wide:py-2.5',
      )}
      {...data}
    >
      <span
        className={cn(
          'flex max-w-full flex-wrap items-baseline gap-x-2',
          detail === undefined ? 'shrink-0' : 'min-w-0 flex-1 folded-row:flex-none',
        )}
      >
        <Label id={labelId} htmlFor={controlId} className={LABEL}>
          {detail === undefined ? (
            label
          ) : (
            <>
              <span className='block text-row text-ink'>{label}</span>
              {detail && <span className='mt-0.5 block text-detail'>{detail}</span>}
            </>
          )}
        </Label>
        {saveState && <SaveNote state={saveState} />}
      </span>
      <span
        className={cn(
          'flex min-w-0 flex-wrap items-center justify-end gap-1.5 text-property-value text-ink',
          detail === undefined
            ? 'flex-[1_1_10rem]'
            : 'max-w-3/5 flex-none folded-row:my-0 folded-row:max-w-full folded-row:justify-start',
          TALL,
          stacksOnPhone && 'max-wide:my-0 max-wide:flex-auto max-wide:justify-start',
        )}
      >
        {control}
      </span>
    </div>
  );
}

type PropertyGroupProps = Data & {
  ruled?: boolean;
  pinned?: boolean;
  title?: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  showsAction?: boolean;
  children: ReactNode;
};

export function PropertyGroup({
  title,
  detail,
  action,
  showsAction = true,
  ruled = true,
  pinned = false,
  children,
  ...data
}: PropertyGroupProps) {
  const headingId = useId();
  const rows = (
    <div className={cn('flex flex-col py-2.5', ruled && !pinned && 'border-t border-rule')}>
      {children}
    </div>
  );
  if (!title) return <div {...data}>{rows}</div>;
  return (
    <section aria-labelledby={headingId} className='font-text' {...data}>
      <div
        className={cn(
          'flex min-h-link flex-wrap items-center justify-between gap-x-3',
          pinned && 'pinned-paper top-(--group-top,0px) z-10 border-b border-rule short:top-auto',
        )}
      >
        <h3 id={headingId} className='min-w-0 font-text text-group wrap-anywhere text-ink-quiet'>
          {title}
        </h3>
        {action && (
          <span className={cn('ml-auto flex shrink-0', !showsAction && 'invisible')}>{action}</span>
        )}
      </div>
      {detail && (
        <p className='pb-2.5 text-detail text-pretty wrap-anywhere text-ink-quiet'>{detail}</p>
      )}
      {rows}
    </section>
  );
}
