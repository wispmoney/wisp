import {format} from 'date-fns';
import {CircleAlert} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {daysAfter, daysBetween} from '@/utils/day-labels';
import {parseCalendarDate} from '@/utils/month';

import {FittingText, type FittingTexts} from './fitting-text';
import {useWide} from './use-wide';

export type PaymentDay = {
  marks: ReactNode[];
  amount?: FittingTexts;
  spoken: string;
  isLate?: boolean;
};

type PaymentCalendarProps = {
  label: string;
  from: string;
  to: string;
  today: string;
  payments: ReadonlyMap<string, PaymentDay>;
  outside: string;
  chosen?: string;
  onChoose: (date: string | undefined) => void;
  lit?: string;
  onLight?: (date: string | undefined) => void;
  waits?: boolean;
};

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekday = (day: string) => (parseCalendarDate(day).getDay() + 6) % 7;
const wholeWeeks = (from: string, to: string) =>
  daysBetween(daysAfter(from, -weekday(from)), daysAfter(to, WEEK.length - 1 - weekday(to)));
const MOST_MARKS = {wide: 3, compact: 2} as const;

const DAY =
  'group/day relative flex min-h-day min-w-0 flex-col items-center rounded-row px-0.5 font-text tabular-nums transition-[background-color,color,scale,opacity] duration-press press focus-ring disabled:cursor-default';

const FILLS = {
  waits: 'bg-surface motion-safe:animate-breathe [&>*]:invisible',
  outside: 'text-ink-faint',
  empty: 'text-ink-soft',
  due: 'bg-(--day-fill) text-ink focus-inside [--day-fill:var(--color-surface)] hover:[--day-fill:var(--color-day-lit)] data-lit:[--day-fill:var(--color-day-lit)]',
  chosen:
    'focus-outside bg-(--day-fill) text-on-action [--day-fill:var(--color-action)] forced-colors:border forced-colors:border-forced-edge',
} as const;

const LOOKS = {
  wide: 'justify-between py-1.5',
  compact: 'justify-center gap-0.5',
} as const;

const TODAY = 'text-action group-aria-pressed/day:text-on-action';

function LateIcon() {
  return (
    <CircleAlert
      aria-hidden
      className='size-day-late shrink-0 icon-stroke text-attention group-aria-pressed/day:text-on-action'
    />
  );
}

const OVERLAPS =
  'relative rounded-full not-first:ring-2 not-first:ring-(--day-fill) not-first:transition-shadow not-first:duration-press';

function Marks({marks, most}: {marks: ReactNode[]; most: number}) {
  const shown = marks.length > most ? marks.slice(0, most - 1) : marks;
  const more = marks.length - shown.length;
  return (
    <span className='flex min-h-cell-mark items-center justify-center -space-x-1.5'>
      {shown.map((mark, index) => (
        <span key={index} className={cn('grid', OVERLAPS)}>
          {mark}
        </span>
      ))}
      {more > 0 && (
        <span
          className={cn(
            'grid size-cell-mark place-items-center bg-paper text-day-more text-ink-soft',
            OVERLAPS,
          )}
        >
          {more > 9 ? '9+' : `+${more}`}
        </span>
      )}
    </span>
  );
}

export function PaymentCalendar(props: PaymentCalendarProps) {
  const {label, from, to, today, payments, outside, chosen, onChoose, lit, onLight, waits} = props;
  const look = useWide() ? 'wide' : 'compact';
  const box = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string>();
  const days = wholeWeeks(look === 'wide' ? from : today, to);
  const pressable = days.filter((day) => payments.has(day));
  const tabStop =
    [focused, chosen].find((day) => day && pressable.includes(day)) ??
    pressable.find((day) => day >= today) ??
    pressable[0];

  const inWeek = (day: string, step: 1 | -1) => {
    const weekOf = (one: string) => Math.floor(days.indexOf(one) / WEEK.length);
    const ahead = pressable.filter((one) => (weekOf(one) - weekOf(day)) * step > 0);
    const week = ahead.length > 0 && weekOf(ahead[step > 0 ? 0 : ahead.length - 1]);
    const apart = (one: string) => Math.abs(weekday(one) - weekday(day));
    return ahead.filter((one) => weekOf(one) === week).sort((a, b) => apart(a) - apart(b))[0];
  };

  const move = (event: KeyboardEvent, day: string) => {
    const at = pressable.indexOf(day);
    const next = {
      ArrowRight: pressable[at + 1],
      ArrowDown: inWeek(day, 1),
      ArrowLeft: pressable[at - 1],
      ArrowUp: inWeek(day, -1),
      Home: pressable[0],
      End: pressable[pressable.length - 1],
    }[event.key];
    if (next) box.current!.querySelector<HTMLElement>(`[data-day="${next}"]`)!.focus();
    else if (event.key === 'Escape' && chosen) onChoose(undefined);
    else if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
  };

  const cell = (day: string, index: number) => {
    const date = parseCalendarDate(day);
    const payment = payments.get(day);
    const isToday = day === today;
    const isFirst = day.endsWith('-01');
    const isOutside = day < today || day > to;
    const number = format(date, 'd');
    const spoken = [
      isToday && 'Today',
      format(date, 'EEEE d MMMM'),
      payment?.spoken ?? (isOutside ? outside : 'no payments'),
    ]
      .filter(Boolean)
      .join(', ');
    let fill: keyof typeof FILLS = isOutside ? 'outside' : 'empty';
    if (waits) fill = 'waits';
    else if (payment) fill = day === chosen ? 'chosen' : 'due';
    const button = {
      type: 'button',
      'data-day': day,
      'aria-hidden': waits || undefined,
      'data-lit': (payment && lit === day) || undefined,
      'aria-pressed': payment ? day === chosen : undefined,
      disabled: !payment,
      tabIndex: day === tabStop ? 0 : -1,
      onClick: () => onChoose(day === chosen ? undefined : day),
      onKeyDown: (event: KeyboardEvent) => move(event, day),
      onFocus: () => {
        setFocused(day);
        onLight?.(day);
      },
      onBlur: () => onLight?.(undefined),
      onMouseEnter: () => onLight?.(payment && day),
      onMouseLeave: () => onLight?.(undefined),
      className: cn(
        DAY,
        LOOKS[look],
        FILLS[fill],
        isToday && look === 'compact' && !waits && 'today-outline',
      ),
    } as const;
    const marks = <Marks marks={payment?.marks ?? []} most={MOST_MARKS[look]} />;
    const month = format(date, 'MMM');
    if (look === 'compact') {
      let named: string | undefined;
      if (isToday) named = 'Today';
      else if (isFirst) named = `${number} ${month}`;
      return (
        <button key={day} {...button}>
          <span className='sr-only'>{spoken}</span>
          <span aria-hidden className='contents'>
            {payment?.isLate ? (
              <span className='flex items-center gap-px text-chip leading-tight'>
                <LateIcon />
                {number}
              </span>
            ) : (
              <span className={cn('w-full text-chip leading-tight', isToday && TODAY)}>
                <FittingText texts={named ? [{text: named}, {text: number}] : [{text: number}]} />
              </span>
            )}
            {payment && marks}
          </span>
        </button>
      );
    }
    return (
      <button key={day} {...button}>
        <span className='sr-only'>{spoken}</span>
        <span aria-hidden className='contents'>
          <span
            className={cn(
              'flex min-h-lh flex-wrap items-center justify-center gap-x-1 text-chip',
              isToday && TODAY,
              day < today && !payment?.isLate && 'px-day-late-room',
            )}
          >
            {payment?.isLate && <LateIcon />}
            {isToday && <span>Today</span>}
            <span>{number}</span>
            {(isFirst || (index === 0 && !isToday)) && <span>{month}</span>}
          </span>
          {marks}
          <span className='min-h-lh w-full text-pin'>
            {payment?.amount && <FittingText whole texts={payment.amount} />}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className='font-text'>
      <div
        aria-hidden
        className='grid grid-cols-7 gap-day-gap py-1.5 text-center text-tick text-ink-quiet wide:pb-3'
      >
        {WEEK.map((name) => (
          <span key={name} className='truncate'>
            {name}
          </span>
        ))}
      </div>
      <div
        ref={box}
        role='group'
        aria-label={label}
        aria-busy={waits || undefined}
        className='grid auto-rows-fr grid-cols-7 gap-day-gap text-center max-wide:[--spacing-cell-mark:var(--spacing-day-mark)]'
      >
        {days.map(cell)}
      </div>
    </div>
  );
}
