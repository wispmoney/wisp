import {addDays, format, getDaysInMonth, startOfWeek} from 'date-fns';
import {Check, Clock} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Card} from '@/components/ui/card';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

import {type CalendarItem, MONTH_KIND_LABELS, type MonthGroupId} from '../utils/recurring-month';
import {SeriesTile} from './recurring-series-tile';

const DAY_CHIPS = 3;
/** On phones a day is too narrow for names or to tap one payment, so it shows logos and opens its list. */
const PHONE_DAY_TILES = 2;

/**
 * This month as a calendar, weeks from Monday: each payment on the day it was paid or is expected. A payment still
 * late from an earlier month, or this month's paid a few days early in the last one, is listed above the grid, since
 * its day is not on it. A day with more payments than fit, and any day on a phone, lists its payments under the grid
 * as rows.
 */
export function RecurringCalendar({
  asOf,
  items,
  formatItemAmount,
  rowFor,
  selectedKey,
  onOpen,
}: {
  asOf: string;
  items: CalendarItem[];
  formatItemAmount: (item: CalendarItem) => string;
  rowFor: (item: CalendarItem) => ReactNode;
  selectedKey: string | null;
  onOpen: (key: string) => void;
}) {
  const phone = useIsMobile();
  const [chosenDay, setOpenDay] = useState<string | null>(null);
  // A phone always lists one day's payments: today's until another day is tapped.
  const openDay = chosenDay ?? (phone ? asOf : null);
  const toggleDay = (date: string) => setOpenDay((current) => (current === date ? null : date));
  const month = asOf.slice(0, 7);
  const first = parseCalendarDate(`${month}-01`);
  const days = Array.from({length: getDaysInMonth(first)}, (_, index) => addDays(first, index));
  const lead = (first.getDay() + 6) % 7;
  const weekdays = Array.from({length: 7}, (_, index) =>
    addDays(startOfWeek(first, {weekStartsOn: 1}), index),
  );
  const before = items.filter((item) => item.date < `${month}-01`);
  const earlier = (
    [
      ['Still late from', before.filter(({kind}) => kind !== 'paid')],
      ['Paid early, in', before.filter(({kind}) => kind === 'paid')],
    ] as const
  )
    .filter(([, list]) => list.length > 0)
    .map(([prefix, list]) => ({
      label: `${prefix} ${format(parseCalendarDate(list[0].date), 'MMMM')}`,
      list,
    }));
  const dayItems = openDay ? items.filter((item) => item.date === openDay) : [];
  const rows = (list: CalendarItem[], label: string) => (
    <ul aria-label={label} className='divide-y divide-border/60 rounded-lg border'>
      {list.map((item) => (
        <li key={item.id} data-testid={`recurring-calendar-item-${item.series.key}`}>
          {rowFor(item)}
        </li>
      ))}
    </ul>
  );

  return (
    <Card className='grid grid-cols-1 gap-3 p-4 max-sm:px-2'>
      {earlier.map(({label, list}) =>
        phone ? (
          <div key={label} className='grid grid-cols-1 gap-2'>
            <p className='px-2 text-body-small text-muted-foreground'>{label}</p>
            {rows(list, label)}
          </div>
        ) : (
          <div
            key={label}
            className='flex flex-wrap items-center gap-2 text-body-small text-muted-foreground'
          >
            <span>{label}</span>
            {list.map((item) => (
              <span key={item.id} className='w-32 max-w-full'>
                <CalendarChip
                  item={item}
                  amount={formatItemAmount(item)}
                  selected={item.series.key === selectedKey}
                  onOpen={onOpen}
                />
              </span>
            ))}
          </div>
        ),
      )}
      <div
        aria-hidden
        className='grid grid-cols-7 gap-1 text-center text-caption text-muted-foreground'
      >
        {weekdays.map((day) => (
          <span key={day.getDay()} className='py-1'>
            {format(day, phone ? 'EEEEE' : 'EEE')}
          </span>
        ))}
      </div>
      <ol aria-label={`${format(first, 'MMMM')} calendar`} className='grid grid-cols-7 gap-1'>
        {Array.from({length: lead}, (_, index) => (
          <li key={`lead-${index}`} aria-hidden />
        ))}
        {days.map((day) => {
          const date = format(day, 'yyyy-MM-dd');
          const onDay = items.filter((item) => item.date === date);
          const number = (
            <span
              className={cn(
                'px-1 text-caption text-muted-foreground',
                date >= asOf && 'text-foreground',
                date === asOf && 'font-semibold',
              )}
            >
              {day.getDate()}
            </span>
          );
          return (
            <li
              key={date}
              data-testid={`recurring-day-${date}`}
              aria-current={date === asOf ? 'date' : undefined}
              className={cn(
                'flex min-h-20 min-w-0 flex-col gap-1 rounded-md bg-sunk p-1 max-md:min-h-14 max-md:p-0',
                date === asOf && 'outline-2 -outline-offset-2 outline-primary',
                date === openDay && 'wash-selection',
              )}
            >
              {phone ? (
                <button
                  type='button'
                  onClick={() => setOpenDay(date)}
                  aria-pressed={date === openDay}
                  aria-label={`${format(day, 'd MMMM')}: ${
                    onDay
                      .map((item) => `${item.series.name}, ${MONTH_KIND_LABELS[item.kind]}`)
                      .join('; ') || 'nothing due'
                  }`}
                  className='flex h-full min-h-14 w-full min-w-0 flex-col gap-1 rounded-md p-0.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
                >
                  {number}
                  <span className='flex flex-wrap items-center gap-0.5 px-0.5'>
                    {onDay.slice(0, PHONE_DAY_TILES).map((item) => (
                      <SeriesTile
                        key={item.id}
                        series={item.series}
                        iconClassName='size-3'
                        className={cn(
                          'size-5',
                          item.kind === 'paid' && 'opacity-50',
                          item.kind === 'late' && 'ring-2 ring-warning',
                        )}
                      />
                    ))}
                    {onDay.length > PHONE_DAY_TILES && (
                      <span className='text-caption text-muted-foreground'>
                        +{onDay.length - PHONE_DAY_TILES}
                      </span>
                    )}
                  </span>
                </button>
              ) : (
                <>
                  {number}
                  {onDay.slice(0, DAY_CHIPS).map((item) => (
                    <CalendarChip
                      key={item.id}
                      item={item}
                      amount={formatItemAmount(item)}
                      selected={item.series.key === selectedKey}
                      onOpen={onOpen}
                    />
                  ))}
                  {onDay.length > DAY_CHIPS && (
                    <button
                      type='button'
                      onClick={() => toggleDay(date)}
                      aria-expanded={date === openDay}
                      className='rounded-sm px-1 text-left text-caption text-primary hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11'
                    >
                      +{onDay.length - DAY_CHIPS} more
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {phone && openDay && dayItems.length === 0 && (
        <p className='px-2 text-body-small text-muted-foreground'>
          Nothing on {format(parseCalendarDate(openDay), 'EEEE d MMMM')}
        </p>
      )}
      {openDay && dayItems.length > 0 && (
        <section
          aria-label={`Payments on ${format(parseCalendarDate(openDay), 'd MMMM')}`}
          className='grid grid-cols-1 gap-2'
        >
          <h3 className='text-card-title max-sm:px-2'>
            {format(parseCalendarDate(openDay), 'EEEE d MMMM')}
          </h3>
          {rows(dayItems, `Payments on ${format(parseCalendarDate(openDay), 'd MMMM')}`)}
        </section>
      )}
      <p className='flex flex-wrap gap-x-4 gap-y-1 text-body-small text-muted-foreground max-sm:px-2'>
        <span className='inline-flex items-center gap-1'>
          {phone ? (
            <span aria-hidden className='size-3 rounded-full bg-muted-foreground opacity-50' />
          ) : (
            <Check aria-hidden className='size-3.5' />
          )}
          Paid
        </span>
        <span className='inline-flex items-center gap-1'>
          {phone ? (
            <span aria-hidden className='size-3 rounded-full ring-2 ring-warning' />
          ) : (
            <Clock aria-hidden className='size-3.5 text-warning' />
          )}
          Late
        </span>
      </p>
    </Card>
  );
}

function KindIcon({kind}: {kind: MonthGroupId}) {
  if (kind === 'paid') return <Check aria-hidden className='size-3 shrink-0' />;
  if (kind === 'late') return <Clock aria-hidden className='size-3 shrink-0' />;
  return null;
}

function CalendarChip({
  item,
  amount,
  selected,
  onOpen,
}: {
  item: CalendarItem;
  amount: string;
  selected: boolean;
  onOpen: (key: string) => void;
}) {
  const {series, kind} = item;
  const isIncome = series.direction === 'INCOME';
  return (
    <button
      type='button'
      onClick={() => onOpen(series.key)}
      aria-current={selected || undefined}
      aria-label={`${series.name}, ${isIncome ? '+' : ''}${amount}, ${MONTH_KIND_LABELS[kind]}`}
      className={cn(
        'grid w-full min-w-0 rounded-sm bg-card px-1 py-0.5 text-left text-caption leading-tight hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:outline-2 aria-[current=true]:-outline-offset-2 aria-[current=true]:outline-primary pointer-coarse:min-h-11',
        kind === 'paid' && 'text-muted-foreground',
        kind === 'late' && 'bg-warning-muted text-warning',
      )}
    >
      <span className='flex min-w-0 items-center gap-1 font-medium'>
        <SeriesTile series={series} className='size-4' iconClassName='size-2.5' />
        <span className='truncate'>{series.name}</span>
        <KindIcon kind={kind} />
      </span>
      <span className={cn('truncate numeric', isIncome && kind !== 'late' && 'text-success')}>
        {isIncome && '+'}
        {amount}
      </span>
    </button>
  );
}
