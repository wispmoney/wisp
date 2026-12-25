import {format} from 'date-fns';
import {CircleAlert} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {daysBetween} from '@/utils/day-labels';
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
  chosen?: string;
  onChoose: (date: string | undefined) => void;
  lit?: string;
  onLight?: (date: string | undefined) => void;
  waits?: 'every-day' | 'past-days';
};

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MOST_MARKS = {grid: 3, strip: 2} as const;

const DAY =
  'group/day relative flex min-w-0 flex-col items-center font-text tabular-nums transition-[background-color,color,scale,opacity] duration-press press focus-ring disabled:cursor-default';

const FILLS = {
  waits: 'bg-surface motion-safe:animate-breathe [&>*]:invisible',
  empty: 'text-ink-quiet',
  due: 'bg-surface text-ink focus-inside hover:bg-day-lit data-lit:bg-day-lit',
  chosen:
    'focus-outside bg-action text-on-action forced-colors:border forced-colors:border-forced-edge',
} as const;

const LOOKS = {
  grid: 'min-h-day justify-between rounded-row px-0.5 py-1.5',
  strip: 'min-h-day-pill-height w-day-pill shrink-0 justify-center gap-1 rounded-day',
} as const;

function LateIcon() {
  return (
    <CircleAlert
      aria-hidden
      className='size-day-late shrink-0 icon-stroke text-attention group-aria-pressed/day:text-on-action'
    />
  );
}

function Marks({marks, most}: {marks: ReactNode[]; most: number}) {
  const shown = marks.length > most ? marks.slice(0, most - 1) : marks;
  const more = marks.length - shown.length;
  return (
    <span className='flex min-h-cell-mark items-center justify-center -space-x-1.5'>
      {shown.map((mark, index) => (
        <span key={index} className='rounded-full ring-2 ring-paper'>
          {mark}
        </span>
      ))}
      {more > 0 && (
        <span className='grid h-cell-mark min-w-cell-mark place-items-center rounded-full bg-paper px-0.5 text-count text-ink-soft ring-2 ring-paper'>
          +{more}
        </span>
      )}
    </span>
  );
}

export function PaymentCalendar(props: PaymentCalendarProps) {
  const {label, from, to, today, payments, chosen, onChoose, lit, onLight, waits} = props;
  const look = useWide() ? 'grid' : 'strip';
  const box = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string>();
  const days = daysBetween(from, to);
  const pressable = days.filter((day) => payments.has(day));
  const tabStop =
    [focused, chosen].find((day) => day && payments.has(day)) ??
    pressable.find((day) => day >= today) ??
    pressable[0];

  const start = chosen ?? today;
  const opensAt = useRef(start);
  useLayoutEffect(() => {
    const strip = box.current!;
    if (look === 'grid') return;
    const day = strip.querySelector<HTMLElement>(`[data-day="${opensAt.current}"]`);
    if (!day) return;
    const inset = parseFloat(getComputedStyle(strip).paddingLeft);
    strip.scrollLeft +=
      day.getBoundingClientRect().left - strip.getBoundingClientRect().left - inset;
  }, [look, from]);

  const move = (event: KeyboardEvent, day: string) => {
    const at = pressable.indexOf(day);
    const next = {
      ArrowRight: pressable[at + 1],
      ArrowDown: pressable[at + 1],
      ArrowLeft: pressable[at - 1],
      ArrowUp: pressable[at - 1],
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
    const number = format(date, 'd');
    const spoken = [
      isToday && 'Today',
      format(date, 'EEEE d MMMM'),
      payment?.spoken ?? 'no payments',
    ]
      .filter(Boolean)
      .join(', ');
    let fill: keyof typeof FILLS = 'empty';
    const isWaiting = waits === 'every-day' || (waits === 'past-days' && day < today);
    if (isWaiting) fill = 'waits';
    else if (payment) fill = day === chosen ? 'chosen' : 'due';
    const button = {
      type: 'button',
      'data-day': day,
      'aria-hidden': isWaiting || undefined,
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
      className: cn(DAY, LOOKS[look], FILLS[fill]),
    } as const;
    const marks = <Marks marks={payment?.marks ?? []} most={MOST_MARKS[look]} />;
    if (look === 'strip')
      return (
        <button key={day} {...button}>
          <span className='sr-only'>{spoken}</span>
          <span aria-hidden className='contents'>
            <span
              className={cn(
                'flex items-center gap-0.5 text-tick',
                isToday && 'text-action group-aria-pressed/day:text-on-action',
              )}
            >
              {payment?.isLate && <LateIcon />}
              {isToday ? 'Today' : format(date, 'EEE')}
            </span>
            <span
              className={cn(
                'flex h-lh items-center text-context whitespace-nowrap',
                isFirst && 'text-chip leading-none',
              )}
            >
              {isFirst ? format(date, 'd MMM') : number}
            </span>
            {marks}
          </span>
        </button>
      );
    return (
      <button
        key={day}
        {...button}
        style={index === 0 ? {gridColumnStart: ((date.getDay() + 6) % 7) + 1} : undefined}
      >
        <span className='sr-only'>{spoken}</span>
        <span aria-hidden className='contents'>
          <span
            className={cn(
              'flex h-lh flex-wrap items-center justify-center gap-x-1 overflow-hidden text-chip',
              isToday && 'text-action group-aria-pressed/day:text-on-action',
            )}
          >
            {payment?.isLate && <LateIcon />}
            {isToday && <span>Today</span>}
            <span>{number}</span>
            {(isFirst || (index === 0 && !isToday)) && <span>{format(date, 'MMM')}</span>}
          </span>
          {marks}
          <span className='min-h-lh w-full text-pin'>
            {payment?.amount && <FittingText whole texts={payment.amount} />}
          </span>
        </span>
      </button>
    );
  };

  if (look === 'strip')
    return (
      <div className='-mx-edge fade-sides'>
        <div
          ref={box}
          role='group'
          aria-label={label}
          data-payment-calendar='strip'
          aria-busy={waits ? true : undefined}
          tabIndex={pressable.length > 0 ? -1 : 0}
          className='relative no-scrollbar flex snap-x snap-proximity scroll-px-edge gap-0.75 overflow-x-auto overscroll-x-contain px-edge py-1.25 focus-inside *:snap-start'
        >
          {days.map(cell)}
        </div>
      </div>
    );
  return (
    <div className='font-text'>
      <div
        aria-hidden
        className='grid grid-cols-7 gap-day-gap pt-1.5 pb-3 text-center text-tick text-ink-quiet'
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
        data-payment-calendar='grid'
        aria-busy={waits ? true : undefined}
        className='grid grid-cols-7 gap-day-gap text-center'
      >
        {days.map(cell)}
      </div>
    </div>
  );
}
