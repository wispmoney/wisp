import {Check, ChevronRight, LoaderCircle} from 'lucide-react';
import {type ComponentProps, type ReactNode, useRef} from 'react';

import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {type FailureInPlace, GivesWay} from './gives-way';
import {LineBone} from './line-bone';

export const CHOICE =
  'row-surface flex min-h-choice w-full items-center gap-3 py-1.5 text-left font-text text-choice text-ink outline-none [--fill-inset:var(--inset-choice)] [--fill-radius:var(--radius-choice)] disabled:opacity-50';

export function Tick({checked}: {checked: boolean}) {
  return (
    <span
      aria-hidden
      data-tick
      className={cn(
        'ml-auto grid size-check shrink-0 place-items-center rounded-check transition-colors duration-press forced-colors:border forced-colors:border-forced-edge',
        checked ? 'bg-action text-on-action' : 'inset-ring inset-ring-ink-quiet',
        '[&_svg]:size-check-glyph [&_svg]:icon-stroke',
      )}
    >
      {checked && <Check />}
    </span>
  );
}

export const ChosenCheck = ({shown = true}: {shown?: boolean}) => (
  <Check
    aria-hidden
    className={cn('ml-auto size-check shrink-0 icon-stroke text-action', !shown && 'invisible')}
  />
);

export function ChoiceBones({
  label,
  count,
  detailed = false,
  marked = false,
  leadsOn = false,
}: {
  label: string;
  count: number;
  detailed?: boolean;
  marked?: boolean;
  leadsOn?: boolean;
}) {
  return (
    <div role='status'>
      <span className='sr-only font-text'>{label}</span>
      {Array.from({length: count}, (_, index) => (
        <span
          key={index}
          className={cn(
            'flex min-h-choice items-center gap-3 py-1.5 font-text text-choice',
            detailed && 'min-h-choice-lines',
          )}
        >
          {detailed ? (
            <>
              <LineBone className='size-bank-mark' />
              <span className='grid min-w-0 flex-1 grid-cols-1 gap-2'>
                <LineBone className='h-3 w-28' />
                <LineBone className='h-2.5 w-40' />
              </span>
              <LineBone className='size-check rounded-check' />
            </>
          ) : (
            <>
              {leadsOn && <LineBone className='size-bank-mark' />}
              {marked && <LineBone className='size-choice-mark' />}
              <span className='flex h-lh min-w-0 items-center'>
                <LineBone className='h-3 w-28' />
              </span>
              {leadsOn && (
                <ChevronRight
                  aria-hidden
                  className='ml-auto size-4 shrink-0 icon-stroke text-ink-quiet'
                />
              )}
            </>
          )}
        </span>
      ))}
    </div>
  );
}

export function ChoiceLabel({
  mark,
  checked,
  cut = false,
  failure,
  note,
  children,
}: {
  mark?: ReactNode;
  checked: boolean;
  cut?: boolean;
  failure?: FailureInPlace;
  note?: string;
  children: ReactNode;
}) {
  const label = (
    <span
      className={cn(
        'min-w-0',
        note === undefined && 'flex-1',
        cut ? 'truncate' : 'wrap-anywhere',
        checked && 'text-action',
      )}
    >
      {failure ? (
        <GivesWay announced={false} failure={failure} className='text-message'>
          <span className='text-choice'>{children}</span>
        </GivesWay>
      ) : (
        children
      )}
    </span>
  );
  return (
    <>
      {mark}
      {note === undefined ? (
        label
      ) : (
        <span className='flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3'>
          {label}
          <span className='text-detail text-ink-quiet tabular-nums'>{note}</span>
        </span>
      )}
    </>
  );
}

export type ChoiceSaving = {saving: boolean; failure: FailureInPlace; hint?: ReactNode};

export function ChoiceEnd({
  checked,
  saving,
  hint,
}: Omit<ChoiceSaving, 'failure'> & {checked: boolean}) {
  const end = () => {
    if (saving)
      return (
        <LoaderCircle
          aria-hidden
          data-saving
          className='size-check icon-stroke text-ink-quiet motion-safe:animate-spin'
        />
      );
    return checked ? <ChosenCheck /> : hint;
  };
  return <span className='ml-auto grid size-key shrink-0 place-items-center'>{end()}</span>;
}

type Outcome = 'saving' | 'failed';

function ChoiceDetail({lines, outcome}: {lines: readonly string[]; outcome?: Outcome}) {
  return (
    <span className='grid text-detail text-ink-quiet *:col-start-1 *:row-start-1'>
      <span className={cn(outcome && 'invisible')}>
        {lines.map((line) => (
          <span key={line} className='block'>
            {line}
          </span>
        ))}
      </span>
      {outcome === 'saving' && <span>Saving…</span>}
      {outcome === 'failed' && (
        <span className='text-negative'>Couldn&apos;t save · Try again</span>
      )}
    </span>
  );
}

type ChoiceLines =
  | {detail: readonly [string, ...string[]]; outcome?: Outcome}
  | {detail?: undefined; outcome?: undefined};

type ChoiceProps = Omit<ComponentProps<'button'>, 'children'> &
  ChoiceLines & {
    checked: boolean;
    mark?: ReactNode;
    many?: boolean;
    isPartOfAbove?: boolean;
    locked?: 'saving' | 'off';
    saves?: ChoiceSaving;
    children: ReactNode;
  };

export function Choice({
  checked,
  mark,
  many = false,
  isPartOfAbove = false,
  detail,
  outcome,
  locked,
  saves,
  className,
  children,
  onClick,
  onPointerDown,
  onKeyDown,
  ...props
}: ChoiceProps) {
  const pointerType = useRef('');
  return (
    <button
      type='button'
      aria-pressed={checked}
      aria-disabled={locked ? true : undefined}
      className={cn(
        CHOICE,
        detail && 'min-h-choice-lines',
        isPartOfAbove && 'pl-8',
        locked === 'off' && 'opacity-50',
        className,
      )}
      onPointerDown={(event) => {
        pointerType.current = event.pointerType;
        onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        pointerType.current = '';
        onKeyDown?.(event);
      }}
      onClick={(event) => {
        if (locked) return;
        selectionHaptic(pointerType.current);
        onClick?.(event);
      }}
      {...props}
    >
      <ChoiceLabel mark={mark} checked={checked} failure={saves?.failure}>
        {detail ? (
          <>
            <span className='block'>{children}</span>
            <ChoiceDetail lines={detail} outcome={outcome} />
          </>
        ) : (
          children
        )}
      </ChoiceLabel>
      {saves && <ChoiceEnd checked={checked} saving={saves.saving} hint={saves.hint} />}
      {many && <Tick checked={checked} />}
      {!saves && !many && checked && <ChosenCheck />}
    </button>
  );
}

type ChoiceStepProps = Omit<ComponentProps<'button'>, 'children' | 'value'> & {
  icon: ReactNode;
  label: ReactNode;
  value?: ReactNode;
  empty: ReactNode;
};

export function ChoiceStep({icon, label, value, empty, className, ...props}: ChoiceStepProps) {
  return (
    <button
      type='button'
      className={cn(
        CHOICE,
        'border-b border-rule last:border-b-0 [&>svg:first-child]:size-glyph [&>svg:first-child]:shrink-0 [&>svg:first-child]:icon-stroke [&>svg:first-child]:text-ink-soft',
        className,
      )}
      {...props}
    >
      {icon}
      <span className='flex min-w-0 flex-1 items-center gap-x-3'>
        <span className='truncate'>{label}</span>
        <span
          className={cn(
            'ml-auto min-w-short-value shrink-9999 truncate text-right text-detail',
            value ? 'text-action' : 'text-ink-quiet',
          )}
        >
          {value ?? empty}
        </span>
      </span>
      <ChevronRight aria-hidden className='size-4 shrink-0 icon-stroke text-ink-quiet' />
    </button>
  );
}
