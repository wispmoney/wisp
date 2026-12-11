import {addDays, format, getDay, getDaysInMonth} from 'date-fns';
import {type ReactNode, useEffect, useLayoutEffect, useRef, useState} from 'react';

import {ChartTable} from '@/features/dashboard/components/chart-table';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney} from '@/features/dashboard/utils/money';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {CHART_TOUCH_SURFACE, useChartTouch, usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import {
  type MonthItem,
  type MonthItemKind,
  itemAmount,
  unconvertedNote,
} from '../utils/recurring-month';

const MONDAY = 1;
/** Half a 44px touch target: a tap this close to a day with payments picks it. */
const REACH_PX = 22;

/** What an inspected day shows: its date, the headline's label, figure and note, and whether the figure is income. */
export type DayReading = {
  when: string;
  label: string;
  figure: string;
  note: string;
  income: boolean;
};

const DAY_BAR: Record<MonthItemKind, string> = {
  paid: 'border border-chart-secondary-edge bg-chart-secondary',
  coming: 'border-2 border-chart-primary',
  late: 'border-2 border-warning text-warning bar-hatch',
};
const STACK: MonthItemKind[] = ['paid', 'late', 'coming'];

type Day = {
  date: string;
  rows: MonthItem[];
  kind: MonthItemKind | undefined;
  parts: {kind: MonthItemKind; cents: number}[];
  knownOut: number;
};

const sum = (rows: MonthItem[]) => rows.reduce((total, {cents}) => total + (cents ?? 0), 0);
const isBill = ({series}: MonthItem) => series.direction !== 'INCOME';

function statusOf(rows: MonthItem[]) {
  const words = rows.map(({kind, series}) => {
    if (kind === 'paid') return series.direction === 'INCOME' ? 'received' : 'paid';
    return kind;
  });
  const text = [...new Set(words)].join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function headlineLabel(rows: MonthItem[], income: boolean) {
  const kinds = new Set(rows.map(({kind}) => kind));
  if (income)
    return kinds.size === 1 && kinds.has('paid') ? 'Received that day' : 'Coming in that day';
  if (kinds.size === 1 && kinds.has('paid')) return 'Paid that day';
  if (kinds.size === 1 && kinds.has('late')) return 'Late';
  return kinds.has('paid') ? 'Paid and due that day' : 'Due that day';
}

/** What some payments of one direction come to, as the headline shows it. */
function figureOf(rows: MonthItem[], baseCurrency: string | null) {
  const unknown = rows.filter(({cents}) => cents === null).length;
  if (unknown < rows.length)
    return `${isBill(rows[0]) ? '' : '+'}${formatMoney(sum(rows) / 100, baseCurrency)}`;
  return rows.length === 1 ? itemAmount(rows[0], baseCurrency) : countLabel(unknown, 'payment');
}

/** A day's payments of one status, bills first, then income. */
function statusFigure(rows: MonthItem[], kind: MonthItemKind, baseCurrency: string | null) {
  const ofKind = rows.filter((row) => row.kind === kind);
  return [ofKind.filter(isBill), ofKind.filter((row) => !isBill(row))]
    .filter((group) => group.length > 0)
    .map((group) => figureOf(group, baseCurrency))
    .join(', ');
}

function readingOf({date, rows}: Day, baseCurrency: string | null): DayReading {
  const bills = rows.filter(isBill);
  const income = bills.length === 0;
  const subject = income ? rows : bills;
  const unknown = subject.filter(({cents}) => cents === null).length;
  const names = [...new Set(rows.map(({series}) => series.name))];
  return {
    when: format(parseCalendarDate(date), 'EEE d MMM'),
    label: headlineLabel(subject, income),
    figure: figureOf(subject, baseCurrency),
    note: [
      names.length > 3 ? countLabel(names.length, 'payment') : names.join(', '),
      unknown > 0 && unconvertedNote(unknown),
    ]
      .filter(Boolean)
      .join(' · '),
    income,
  };
}

/**
 * One bar per day of `asOf`'s month, as tall as the square root of the bills that day, so rent doesn't flatten the
 * rest; each status is its own part of the bar, sized by its amount. A payment still due from last month sits on the
 * 1st, so the bars add up to the month's figures. The whole strip is one surface: the pointer, a touch held or dragged
 * sideways, or keyboard focus on the table's day hands the nearest day's reading to `onInspect`, and null once that
 * ends. A tap keeps its day's reading until the next click elsewhere; a tap or click on a day runs `onDay`. Fills its
 * parent's height.
 */
export function RecurringDayStrip({
  asOf,
  items,
  baseCurrency,
  onDay,
  onInspect,
}: {
  asOf: string;
  items: MonthItem[];
  baseCurrency: string | null;
  onDay: (day: string, kind: MonthItemKind) => void;
  onInspect: (reading: DayReading | null) => void;
}) {
  const first = parseCalendarDate(`${asOf.slice(0, 7)}-01`);
  const dates = Array.from({length: getDaysInMonth(first)}, (_, index) =>
    format(addDays(first, index), 'yyyy-MM-dd'),
  );
  const byDay = new Map<string, MonthItem[]>();
  for (const item of items) {
    const day = item.date < dates[0] ? dates[0] : item.date;
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const days: Day[] = dates.map((date) => {
    const rows = byDay.get(date) ?? [];
    const bills = rows.filter(isBill);
    const parts = STACK.map((kind) => {
      const ofKind = bills.filter((row) => row.kind === kind);
      return ofKind.length > 0 ? {kind, cents: sum(ofKind)} : null;
    }).filter((part) => part !== null);
    return {
      date,
      rows,
      kind: (['late', 'coming', 'paid'] as const).find((one) =>
        (bills.length > 0 ? bills : rows).some((row) => row.kind === one),
      ),
      parts,
      knownOut: sum(bills),
    };
  });
  const max = Math.max(1, ...days.map(({knownOut}) => knownOut));
  const todayIndex = dates.indexOf(asOf);
  const isMonday = (day: string) => getDay(parseCalendarDate(day)) === MONDAY;
  // A Monday right beside Today would print over it.
  const labelled = (day: string, index: number) =>
    index === todayIndex ||
    ((index === 0 || isMonday(day)) && (todayIndex < 0 || Math.abs(index - todayIndex) > 2));
  const gap = (day: string, index: number) => index > 0 && isMonday(day) && 'ml-1 sm:ml-1.5';

  const [pointed, setPointed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const shown = focused ?? pointed ?? pinned;
  const dayAt = (area: HTMLElement | null, x: number) => {
    const nearest = [...(area?.querySelectorAll<HTMLElement>('[data-day]') ?? [])]
      .filter((column) => byDay.has(column.dataset.day!))
      .map((column) => {
        const box = column.getBoundingClientRect();
        return {day: column.dataset.day!, distance: Math.abs(box.left + box.width / 2 - x)};
      })
      .sort((a, b) => a.distance - b.distance)[0];
    return nearest && nearest.distance <= REACH_PX ? nearest.day : null;
  };
  const {ref, touch, handlers} = useChartTouch({
    point: (area, x) => setPointed(dayAt(area, x)),
    leave: () => setPointed(null),
  });

  const shownDay = days.find(({date}) => date === shown);
  const reading = shownDay ? readingOf(shownDay, baseCurrency) : null;
  const latest = useRef({onInspect, reading});
  useLayoutEffect(() => {
    latest.current = {onInspect, reading};
  });
  // The items are rebuilt on every render, so the reading is compared by what it says.
  const readingText = JSON.stringify(reading);
  useEffect(() => latest.current.onInspect(latest.current.reading), [readingText]);
  useEffect(() => () => latest.current.onInspect(null), []);

  usePinRelease(pinned !== null, ref, () => setPinned(null));

  const run = (day: Day | undefined) => day?.kind && onDay(day.date, day.kind);

  return (
    <div className='flex h-full flex-col'>
      <div
        ref={ref}
        role='img'
        aria-label='Payments by day this month. The table below lists every day with payments.'
        data-testid='recurring-day-strip'
        className={cn('flex min-h-0 flex-1 flex-col', CHART_TOUCH_SURFACE)}
        {...handlers}
        onPointerDown={() => setPinned(null)}
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse') setPointed(dayAt(ref.current, event.clientX));
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setPointed(null);
        }}
        onClick={(event) => {
          const day = days.find(({date}) => date === dayAt(ref.current, event.clientX));
          handlers.onClick();
          if (touch && day) setPinned(day.date);
          run(day);
        }}
      >
        <div className='flex min-h-0 flex-1 items-end gap-0.5 sm:gap-1'>
          {days.map((day, index) => {
            const income = day.rows.some(({series}) => series.direction === 'INCOME');
            const height = day.parts.length
              ? `${Math.max(12, Math.sqrt(day.knownOut / max) * 100)}%`
              : 2;
            const weighed = day.parts.some(({cents}) => cents > 0);
            return (
              <div
                key={day.date}
                data-day={day.date}
                data-testid={`recurring-day-${day.date}`}
                data-kind={day.kind}
                className={cn(
                  'flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-sm',
                  shown === day.date && 'wash-hover',
                  focused === day.date && 'outline-2 outline-ring',
                  gap(day.date, index),
                )}
              >
                {income && <span className='size-1.5 shrink-0 rounded-full bg-chart-in' />}
                <span
                  className={cn(
                    'flex w-full max-w-3 shrink-0 flex-col-reverse overflow-hidden rounded-t-sm',
                    day.parts.length === 0 && 'bg-border',
                  )}
                  style={{height}}
                >
                  {day.parts.map(({kind, cents}) => (
                    <span
                      key={kind}
                      data-part={kind}
                      className={cn('min-h-1', DAY_BAR[kind])}
                      style={{flex: `${weighed ? cents : 1} 1 0`}}
                    />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
        <div className='mt-1 flex gap-0.5 sm:gap-1' aria-hidden='true'>
          {dates.map((day, index) => (
            <span
              key={day}
              className={cn(
                'relative h-4 min-w-0 flex-1 text-caption',
                gap(day, index),
                index === todayIndex ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              {labelled(day, index) && (
                <span
                  className={cn(
                    'absolute top-0 whitespace-nowrap tabular-nums',
                    index < 2 && 'left-0',
                    index > dates.length - 3 && 'right-0',
                    index >= 2 && index <= dates.length - 3 && 'left-1/2 -translate-x-1/2',
                  )}
                >
                  {index === todayIndex ? 'Today' : format(parseCalendarDate(day), 'd')}
                </span>
              )}
            </span>
          ))}
        </div>
      </div>
      <ChartTable
        caption={`Payments by day, ${format(first, 'MMMM yyyy')}`}
        columns={['Day', 'Payments', 'Paid', 'Coming', 'Late']}
        rows={days
          .filter(({rows}) => rows.length > 0)
          .map((day) => {
            const read = readingOf(day, baseCurrency);
            return {
              key: day.date,
              cells: [
                <button
                  key='day'
                  type='button'
                  data-testid={`recurring-day-action-${day.date}`}
                  onFocus={() => setFocused(day.date)}
                  onBlur={() => setFocused(null)}
                  onClick={() => run(day)}
                >
                  {format(parseCalendarDate(day.date), 'EEEE d MMMM')},{' '}
                  {statusOf(day.rows).toLowerCase()}
                </button>,
                read.note,
                ...(['paid', 'coming', 'late'] as const).map((kind) =>
                  statusFigure(day.rows, kind, baseCurrency),
                ),
              ],
            };
          })}
      />
    </div>
  );
}

/** A legend entry: a small bar drawn as the strip draws `kind`'s days. Its word gives way before the line wraps. */
export function DayKey({kind, children}: {kind: MonthItemKind; children: ReactNode}) {
  return (
    <span className='flex min-w-0 items-center gap-1'>
      <span aria-hidden='true' className={cn('h-2.5 w-2 shrink-0 rounded-t-xs', DAY_BAR[kind])} />
      <span className='truncate'>{children}</span>
    </span>
  );
}
