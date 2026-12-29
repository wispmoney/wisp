import {format} from 'date-fns';
import {CircleAlert} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {daysAfter, daysBetween} from '@/utils/day-labels';
import {parseCalendarDate} from '@/utils/month';

import {FittingText, type FittingTexts} from './fitting-text';
import {type AmountLength, type DayAmount, useAmountLength} from './use-amount-length';
import {useWide} from './use-wide';

type LitBy = 'pointer' | 'focus';
export type DayPayments = {
  marks: ReactNode[];
  amount?: DayAmount;
  incoming?: boolean;
  quiet?: boolean;
};
export type PaymentDay = {
  kinds: readonly DayPayments[];
  spoken: string;
  isLate?: boolean;
};
export type CalendarRows = {late: readonly string[]; high?: readonly string[]};

type PaymentCalendarProps = {
  label: string;
  rows: CalendarRows;
  to: string;
  today: string;
  payments: ReadonlyMap<string, PaymentDay>;
  chosen?: string;
  onChoose: (date: string | undefined) => void;
  lit?: string;
  onLight?: (by: LitBy, date: string | undefined) => void;
  waits?: boolean;
};

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekday = (day: string) => (parseCalendarDate(day).getDay() + 6) % 7;
const mondayOf = (day: string) => daysAfter(day, -weekday(day));
const weekFrom = (monday: string) => daysBetween(monday, daysAfter(monday, WEEK.length - 1));
const MOST_MARKS = {wide: 3, compact: 2} as const;

const DAY =
  'group/day relative flex min-w-0 flex-col items-center rounded-row font-text tabular-nums transition-[background-color,color,scale,opacity] duration-press press focus-ring disabled:cursor-default';

const FILLS = {
  waits: 'bg-surface motion-safe:animate-breathe [&>*]:invisible',
  empty: 'text-ink-soft',
  due: 'justify-between bg-(--day-fill) text-ink focus-inside [--day-fill:var(--color-surface)] data-lit:[--day-fill:var(--color-day-lit)]',
  quiet:
    'justify-between bg-(--day-fill) text-ink-soft focus-inside inset-ring inset-ring-rule [--day-fill:var(--color-paper)] data-lit:[--day-fill:var(--color-surface)]',
  chosen:
    'focus-outside justify-between bg-(--day-fill) text-on-action [--day-fill:var(--color-action)] forced-colors:border forced-colors:border-forced-edge',
} as const;

const ROOMS = {wide: 'px-0.5 py-1.5', compact: 'px-px py-0.5'} as const;
const DATES = {
  wide: 'w-full text-chip',
  compact: 'w-full text-day',
} as const;
const AMOUNTS = {wide: 'text-pin', compact: 'text-axis font-semibold'} as const;

const LOW_ROW_REACH = {
  first: 'low-day-reach pointer-coarse:before:bottom-0',
  last: 'low-day-reach pointer-coarse:before:top-0',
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
  'relative rounded-full bg-(--day-fill) not-first:ring-2 not-first:ring-(--day-fill) not-first:transition-shadow not-first:duration-press';

function Marks({kinds, look}: {kinds: readonly DayPayments[]; look: keyof typeof MOST_MARKS}) {
  const isMixed = kinds.length > 1;
  const most = isMixed ? MOST_MARKS.wide : MOST_MARKS[look];
  const all = kinds.flatMap(({marks, quiet}) => marks.map((mark) => ({mark, quiet})));
  const oneOfEach = kinds.map(({marks, quiet}) => ({mark: marks[0], quiet}));
  const some = isMixed ? oneOfEach : all.slice(0, most - 1);
  const shown = all.length > most ? some : all;
  const more = all.length - shown.length;
  return (
    <span
      className={cn(
        'flex min-h-cell-mark items-center justify-center -space-x-1.5',
        isMixed &&
          '[--spacing-cell-glyph:var(--spacing-pair-glyph)] [--spacing-cell-mark:var(--spacing-pair-mark)]',
      )}
    >
      {shown.map(({mark, quiet}, index) => (
        <span key={index} className={cn('grid', OVERLAPS)}>
          <span className={cn('grid', quiet && 'opacity-60 group-aria-pressed/day:opacity-100')}>
            {mark}
          </span>
        </span>
      ))}
      {more > 0 && (
        <span
          className={cn(
            OVERLAPS,
            'grid size-cell-mark place-items-center bg-paper text-day-more text-ink-soft',
          )}
        >
          {more > 9 ? '9+' : `+${more}`}
        </span>
      )}
    </span>
  );
}

function toneOf({incoming, quiet}: DayPayments) {
  if (incoming) return quiet ? 'font-medium text-positive-quiet' : 'text-positive';
  return quiet && 'font-medium text-ink-quiet';
}

function Amounts({
  kinds,
  look,
  length,
}: {
  kinds: readonly DayPayments[];
  look: keyof typeof AMOUNTS;
  length: AmountLength;
}) {
  const isMixed = kinds.length > 1;
  return (
    <span
      className={cn(
        'flex w-full flex-col whitespace-nowrap',
        AMOUNTS[look],
        isMixed && look === 'wide' && 'leading-day-pair',
        !isMixed && look === 'compact' && 'pb-0.5',
      )}
    >
      {kinds.map((kind, index) => (
        <span
          key={index}
          data-amount={kind.incoming ? 'income' : 'bills'}
          className={cn(toneOf(kind), 'group-aria-pressed/day:text-on-action')}
        >
          {kind.amount?.texts[length]}
        </span>
      ))}
    </span>
  );
}

export function PaymentCalendar(props: PaymentCalendarProps) {
  const {label, rows, to, today, payments, chosen, onChoose, lit, onLight, waits} = props;
  const look = useWide() ? 'wide' : 'compact';
  const whole = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string>();

  const thisWeek = mondayOf(today);
  const mondays = daysBetween(thisWeek, to).filter((day) => weekday(day) === 0);
  const lateWeeks = rows.late.map(mondayOf).filter((monday) => monday < thisWeek);
  const earlier = look === 'wide' ? [...new Set(lateWeeks)].sort() : [];
  const weeks = [...earlier, ...mondays].map(weekFrom);
  const isLate = (day: string) =>
    day < today && (waits ? rows.late.includes(day) : payments.has(day));
  const isShown = (day: string) => (day >= today && day <= to) || isLate(day);
  const lowWeeks = weeks.filter(
    (week, index) =>
      (index === 0 || index === weeks.length - 1) &&
      rows.high &&
      !week.some((day) => rows.high!.includes(day)),
  );
  const lowEndOf = (week: string[]) => {
    if (!lowWeeks.includes(week)) return undefined;
    return week === weeks[0] ? 'first' : 'last';
  };
  const days = weeks.flat();
  const pressable = days.filter((day) => payments.has(day) && isShown(day));
  const inLowWeek = (day: string) => lowWeeks.some((week) => week.includes(day));
  const amounts = pressable
    .filter((day) => !inLowWeek(day))
    .flatMap((day) => payments.get(day)!.kinds.flatMap(({amount}) => amount ?? []));
  const {ruler, hasRoom, length} = useAmountLength(whole, look, amounts);
  const heightOf = (week: string[]) => {
    if (lowWeeks.includes(week)) return 'var(--spacing-day-low)';
    return hasRoom ? 'var(--spacing-day-full)' : 'var(--spacing-day)';
  };

  const tabStop =
    [focused, chosen].find((day) => day && pressable.includes(day)) ??
    pressable.find((day) => day >= today) ??
    pressable[0];

  const inWeek = (day: string, step: 1 | -1) => {
    const weekOf = (one: string) => Math.floor(days.indexOf(one) / WEEK.length);
    const ahead = pressable.filter((one) => (weekOf(one) - weekOf(day)) * step > 0);
    const [nearest] = step > 0 ? ahead : ahead.slice(-1);
    const apart = (one: string) => Math.abs(weekday(one) - weekday(day));
    return ahead
      .filter((one) => nearest && weekOf(one) === weekOf(nearest))
      .sort((a, b) => apart(a) - apart(b))[0];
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

  const cell = (day: string, low: keyof typeof LOW_ROW_REACH | undefined) => {
    if (!isShown(day)) return <span key={day} aria-hidden />;
    const date = parseCalendarDate(day);
    const payment = payments.get(day);
    const isToday = day === today;
    const isChosen = payment !== undefined && day === chosen;
    const isFirst = day.endsWith('-01');
    const number = format(date, 'd');
    const month = format(date, 'MMM');
    const spoken = [
      isToday && 'Today',
      format(date, 'EEEE d MMMM'),
      payment?.spoken ?? 'no payments',
    ]
      .filter(Boolean)
      .join(', ');
    let fill: keyof typeof FILLS = 'empty';
    if (waits) fill = 'waits';
    else if (isChosen) fill = 'chosen';
    else if (payment) fill = payment.kinds.every(({quiet}) => quiet) ? 'quiet' : 'due';
    const dated = `${number} ${month}`;
    const isWide = look === 'wide';
    let texts: FittingTexts = [{text: number}];
    if (isToday && isWide)
      texts = [
        {text: `Today ${isFirst ? dated : number}`},
        {text: `Today ${number}`},
        {text: 'Today'},
      ];
    else if (isToday) texts = [{text: 'Today'}, {text: number}];
    else if (isFirst) texts = [{text: dated}, {text: number}];
    return (
      <button
        key={day}
        type='button'
        data-day={day}
        aria-hidden={waits || undefined}
        data-lit={(payment && lit === day) || undefined}
        aria-pressed={payment && isChosen}
        disabled={!payment}
        tabIndex={day === tabStop ? 0 : -1}
        onClick={() => onChoose(isChosen ? undefined : day)}
        onKeyDown={(event) => move(event, day)}
        onFocus={({currentTarget}) => {
          setFocused(day);
          onLight?.('focus', currentTarget.matches(':focus-visible') ? day : undefined);
        }}
        onBlur={() => onLight?.('focus', undefined)}
        onPointerEnter={({pointerType}) => {
          if (pointerType !== 'touch') onLight?.('pointer', payment && day);
        }}
        onPointerLeave={() => onLight?.('pointer', undefined)}
        className={cn(
          DAY,
          ROOMS[look],
          payment && payment.kinds.length > 1 && 'wide:py-1',
          FILLS[fill],
          payment && low && LOW_ROW_REACH[low],
          isToday && look === 'compact' && !waits && 'today-outline',
        )}
      >
        <span className='sr-only'>{spoken}</span>
        <span aria-hidden className='contents'>
          <span className={cn('flex items-center justify-center', DATES[look], isToday && TODAY)}>
            {payment?.isLate ? (
              <span className='flex h-lh flex-wrap justify-center gap-x-1 overflow-hidden'>
                <span className='flex items-center gap-px wide:gap-x-1'>
                  <LateIcon />
                  {number}
                </span>
                {isWide && <span>{month}</span>}
              </span>
            ) : (
              <span className='w-full'>
                <FittingText texts={texts} />
              </span>
            )}
          </span>
          {payment && !low && (
            <>
              <Marks kinds={payment.kinds} look={look} />
              {length && <Amounts kinds={payment.kinds} look={look} length={length} />}
            </>
          )}
        </span>
      </button>
    );
  };

  return (
    <div ref={whole} className='relative font-text'>
      <div
        aria-hidden
        className='grid grid-cols-7 gap-day-gap py-1.5 text-center text-tick text-ink-quiet wide:pb-3'
      >
        {WEEK.map((name, index) => (
          <span key={name} data-day-room={index === 0 || undefined} className='truncate'>
            {name}
          </span>
        ))}
      </div>
      <div
        ref={box}
        role='group'
        aria-label={label}
        aria-busy={waits || undefined}
        style={{gridTemplateRows: weeks.map(heightOf).join(' ')}}
        className='grid grid-cols-7 gap-day-gap text-center max-wide:[--spacing-cell-mark:var(--spacing-day-mark)]'
      >
        {weeks.flatMap((week) => week.map((day) => cell(day, lowEndOf(week))))}
      </div>
      <span
        aria-hidden
        className={cn(
          'invisible absolute top-0 left-0 size-0 overflow-hidden',
          'tabular-nums',
          AMOUNTS[look],
        )}
      >
        {ruler.map(({length, texts}) => (
          <span key={length} data-length={length} className='absolute flex w-max flex-col'>
            {texts.map((text) => (
              <span key={text} data-text={text} className='after:content-[attr(data-text)]' />
            ))}
          </span>
        ))}
      </span>
    </div>
  );
}
