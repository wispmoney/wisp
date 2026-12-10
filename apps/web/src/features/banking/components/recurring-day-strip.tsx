import {addDays, format, getDay, getDaysInMonth} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney} from '@/features/dashboard/utils/money';
import {cn} from '@/utils/cn';

import {type MonthItem, type MonthItemKind, itemTotals} from '../utils/recurring-month';

const MONDAY = 1;

/**
 * One bar per day of `asOf`'s month, as tall as the square root of what goes out that day, so rent doesn't flatten
 * the rest. A payment still due from last month sits on the 1st, so the bars add up to the month's figures.
 */
export function RecurringDayStrip({
  asOf,
  items,
  baseCurrency,
  onDay,
}: {
  asOf: string;
  items: MonthItem[];
  baseCurrency: string | null;
  onDay: (day: string, kind: MonthItemKind) => void;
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

  return (
    <div className='mt-4' role='group' aria-label='Days this month'>
      <div className='flex h-14 items-end gap-0.5 sm:gap-1'>
        {days.map((day, index) => {
          const rows = byDay.get(day) ?? [];
          const {out} = itemTotals(rows);
          const income = rows.some(({series}) => series.direction === 'INCOME');
          // The bar's height counts bills only, so its colour and tap follow the bills too.
          const bills = rows.filter(({series}) => series.direction !== 'INCOME');
          const kind = (['late', 'coming', 'paid'] as const).find((one) =>
            (bills.length > 0 ? bills : rows).some((row) => row.kind === one),
          );
          const names = [...new Set(rows.map(({series}) => series.name))];
          const label = [
            format(parseCalendarDate(day), 'EEE d MMM'),
            names.length > 3 ? `${names.length} payments` : names.join(', '),
            out > 0 && formatMoney(-out / 100, baseCurrency),
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <button
              key={day}
              type='button'
              data-testid={`recurring-day-${day}`}
              data-kind={kind}
              title={label}
              aria-label={label}
              disabled={!kind}
              onClick={() => kind && onDay(day, kind)}
              className={cn(
                'flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-sm focus-visible:outline-2 focus-visible:outline-ring enabled:hover:wash-hover',
                gap(day, index),
              )}
            >
              {income && <span className='size-1.5 shrink-0 rounded-full bg-success' />}
              <span
                className={cn(
                  'w-full max-w-3 shrink-0 rounded-t-sm',
                  !out && 'bg-border',
                  !!out && kind === 'late' && 'bg-warning',
                  !!out && kind === 'coming' && 'bg-chart-primary',
                  !!out && kind === 'paid' && 'bg-chart-secondary',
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
