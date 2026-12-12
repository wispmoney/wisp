import {Link} from '@tanstack/react-router';
import {differenceInCalendarDays, format} from 'date-fns';
import {ChevronRight, CircleAlert} from 'lucide-react';

import {PageSection, SectionLink, SectionRows} from '@/components/shared/page-section';
import {SeriesTile} from '@/features/banking/components/recurring-series-tile';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {cn} from '@/utils/cn';

import {DUE_ROWS} from '../utils/due-soon';

// The rows' hover reaches past the text on both sides, which keeps the text on the headings' edges.
const ROW =
  'grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-3 py-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

function when(date: string, today: string) {
  const day = parseCalendarDate(date);
  const ahead = differenceInCalendarDays(day, parseCalendarDate(today));
  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return format(day, 'EEE d MMM');
}

export function ComingUp({
  late,
  coming,
  today,
}: {
  late: number;
  coming: readonly MonthItem[];
  today: string;
}) {
  if (late + coming.length === 0) return null;
  const shown = coming.slice(0, DUE_ROWS - (late > 0 ? 1 : 0));
  const more = coming.length - shown.length;
  return (
    <PageSection
      title='Coming up'
      aside={<SectionLink to='/recurring'>{more > 0 ? `${more} more` : 'All'}</SectionLink>}
    >
      <SectionRows>
        {late > 0 && (
          <li className='-mx-3'>
            <Link to='/recurring' className={ROW}>
              <span
                aria-hidden='true'
                className='grid size-9 place-items-center rounded-full bg-warning-muted text-warning'
              >
                <CircleAlert className='size-4' />
              </span>
              <span className='truncate text-body text-warning'>{late.toLocaleString()} late</span>
              <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
            </Link>
          </li>
        )}
        {shown.map(({id, series, date}) => (
          <li key={id} className='-mx-3'>
            <Link to='/recurring' search={{series: series.key}} className={ROW}>
              <SeriesTile series={series} />
              <span className='col-span-2 flex min-w-0 flex-wrap items-center gap-x-3'>
                <span className='min-w-0 flex-[1_1_6rem]'>
                  <span className='block truncate text-body'>{series.name}</span>
                  <span className='block truncate text-body-small text-muted-foreground'>
                    {when(date, today)}
                  </span>
                </span>
                <span
                  className={cn(
                    'ml-auto numeric text-body whitespace-nowrap',
                    series.direction === 'INCOME' && 'text-success',
                  )}
                >
                  {signed(series, formatAmount(series))}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </SectionRows>
    </PageSection>
  );
}
