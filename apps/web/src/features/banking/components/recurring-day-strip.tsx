import {addDays, format, getDay, getDaysInMonth} from 'date-fns';
import {type ReactNode, useRef, useState} from 'react';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney} from '@/features/dashboard/utils/money';
import {cn} from '@/utils/cn';

import {type MonthItem, type MonthItemKind, itemTotals} from '../utils/recurring-month';

const MONDAY = 1;
/** A finger moving this far sideways inspects the days instead of tapping one. */
const DRAG_PX = 8;

/** What an inspected day shows: its date and who is paid, and the amount, kept whole after them. */
export type DayReading = {when: string; amount: string; income: boolean};

/** Paid days are filled bars, days still to pay are outlined, so the colour is not the only sign. */
const DAY_BAR: Record<MonthItemKind, string> = {
  paid: 'border border-chart-secondary-edge bg-chart-secondary',
  coming: 'border-2 border-chart-primary',
  late: 'border-2 border-warning',
};

/**
 * One bar per day of `asOf`'s month, as tall as the square root of what goes out that day, so rent doesn't flatten
 * the rest. A payment still due from last month sits on the 1st, so the bars add up to the month's figures. Pointing
 * at a day, or dragging a finger sideways across them, hands its reading to `onInspect`, and null once that ends; a
 * tap or click runs `onDay`. Fills its parent's height.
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
  const days = Array.from({length: getDaysInMonth(first)}, (_, index) =>
    format(addDays(first, index), 'yyyy-MM-dd'),
  );
  const byDay = new Map<string, MonthItem[]>();
  for (const item of items) {
    const day = item.date < days[0] ? days[0] : item.date;
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const max = Math.max(1, ...days.map((day) => itemTotals(byDay.get(day) ?? []).out));
  const todayIndex = days.indexOf(asOf);
  const isMonday = (day: string) => getDay(parseCalendarDate(day)) === MONDAY;
  // A Monday right beside Today would print over it.
  const labelled = (day: string, index: number) =>
    index === todayIndex ||
    ((index === 0 || isMonday(day)) && (todayIndex < 0 || Math.abs(index - todayIndex) > 2));
  const gap = (day: string, index: number) => index > 0 && isMonday(day) && 'ml-1 sm:ml-1.5';

  const reading = (day: string): DayReading | null => {
    const rows = byDay.get(day) ?? [];
    if (rows.length === 0) return null;
    const {out, in: incoming} = itemTotals(rows);
    const names = [...new Set(rows.map(({series}) => series.name))];
    return {
      when: [
        format(parseCalendarDate(day), 'EEE d MMM'),
        names.length > 3 ? `${names.length} payments` : names.join(', '),
      ].join(' · '),
      amount:
        out > 0 || incoming === 0
          ? formatMoney(out / 100, baseCurrency)
          : `+${formatMoney(incoming / 100, baseCurrency)}`,
      income: out === 0 && incoming > 0,
    };
  };

  const barsRef = useRef<HTMLDivElement>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  const touch = useRef<{x: number; dragged: boolean} | null>(null);
  const inspect = (day: string | null) => {
    if (day === inspected) return;
    setInspected(day);
    onInspect(day === null ? null : reading(day));
  };
  const dayAt = (x: number) => {
    const buttons = [...(barsRef.current?.querySelectorAll<HTMLElement>('[data-day]') ?? [])];
    const nearest = buttons
      .map((button) => {
        const box = button.getBoundingClientRect();
        return {day: button.dataset.day!, distance: Math.abs(box.left + box.width / 2 - x)};
      })
      .sort((a, b) => a.distance - b.distance)[0];
    return nearest && byDay.has(nearest.day) ? nearest.day : null;
  };

  return (
    <div className='flex h-full flex-col' role='group' aria-label='Days this month'>
      <div
        ref={barsRef}
        className='flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom items-end gap-0.5 select-none sm:gap-1'
        onPointerDown={(event) => {
          touch.current = event.pointerType === 'mouse' ? null : {x: event.clientX, dragged: false};
        }}
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse') return inspect(dayAt(event.clientX));
          const start = touch.current;
          if (!start) return;
          if (Math.abs(event.clientX - start.x) > DRAG_PX) start.dragged = true;
          if (start.dragged) inspect(dayAt(event.clientX));
        }}
        onPointerLeave={(event) => event.pointerType === 'mouse' && inspect(null)}
        onPointerUp={(event) => {
          if (event.pointerType === 'mouse') return;
          inspect(null);
          // A drag ends without a tap, so the page stays where it is.
          if (!touch.current?.dragged) touch.current = null;
        }}
        onPointerCancel={() => {
          touch.current = null;
          inspect(null);
        }}
        onClickCapture={(event) => {
          if (!touch.current?.dragged) return;
          touch.current = null;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {days.map((day, index) => {
          const rows = byDay.get(day) ?? [];
          const {out} = itemTotals(rows);
          const income = rows.some(({series}) => series.direction === 'INCOME');
          // The bar's height counts bills only, so its colour and tap follow the bills too.
          const bills = rows.filter(({series}) => series.direction !== 'INCOME');
          const kind = (['late', 'coming', 'paid'] as const).find((one) =>
            (bills.length > 0 ? bills : rows).some((row) => row.kind === one),
          );
          const read = reading(day);
          const label = read
            ? `${read.when} · ${read.amount}`
            : format(parseCalendarDate(day), 'EEE d MMM');
          return (
            <button
              key={day}
              type='button'
              data-day={day}
              data-testid={`recurring-day-${day}`}
              data-kind={kind}
              aria-label={label}
              disabled={!kind}
              onClick={() => kind && onDay(day, kind)}
              onFocus={() => inspect(day)}
              onBlur={() => inspect(null)}
              className={cn(
                'flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-sm focus-visible:outline-2 focus-visible:outline-ring enabled:hover:wash-hover disabled:pointer-events-none',
                inspected === day && 'wash-hover',
                gap(day, index),
              )}
            >
              {income && <span className='size-1.5 shrink-0 rounded-full bg-success' />}
              <span
                className={cn(
                  'w-full max-w-3 shrink-0 rounded-t-sm',
                  out && kind ? DAY_BAR[kind] : 'bg-border',
                )}
                style={{height: out ? `${Math.max(12, Math.sqrt(out / max) * 100)}%` : 2}}
              />
            </button>
          );
        })}
      </div>
      <div className='mt-1 flex gap-0.5 sm:gap-1' aria-hidden='true'>
        {days.map((day, index) => (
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
                  index > days.length - 3 && 'right-0',
                  index >= 2 && index <= days.length - 3 && 'left-1/2 -translate-x-1/2',
                )}
              >
                {index === todayIndex ? 'Today' : format(parseCalendarDate(day), 'd')}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A legend entry: a small bar drawn as the strip draws `kind`'s days. */
export function DayKey({kind, children}: {kind: MonthItemKind; children: ReactNode}) {
  return (
    <span className='flex items-center gap-1'>
      <span aria-hidden='true' className={cn('h-2.5 w-2 rounded-t-xs', DAY_BAR[kind])} />
      {children}
    </span>
  );
}
