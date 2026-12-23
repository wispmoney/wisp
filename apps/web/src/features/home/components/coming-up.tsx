import {Link} from '@tanstack/react-router';
import {differenceInCalendarDays, format} from 'date-fns';
import {ChevronRight, CircleAlert} from 'lucide-react';

import {Figure} from '@/components/core/figure';
import {PageSection, SectionLink, SectionRows} from '@/components/shared/page-section';
import {SECTION_ROW_LINK} from '@/components/shared/section-heading';
import {SeriesTile} from '@/features/banking/components/recurring-series-tile';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {cn} from '@/utils/cn';

import {DUE_ROWS} from '../utils/due-soon';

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
      aside={<SectionLink to='/upcoming'>{more > 0 ? `${more} more` : 'All'}</SectionLink>}
    >
      <SectionRows>
        {late > 0 && (
          <li className='-mx-bleed'>
            <Link to='/upcoming' className={SECTION_ROW_LINK}>
              <span
                aria-hidden='true'
                className='grid size-9 place-items-center rounded-full bg-warning-muted text-warning'
              >
                <CircleAlert className='size-4' />
              </span>
              <span className='truncate text-body text-warning'>
                {countLabel(late, 'late payment')}
              </span>
              <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
            </Link>
          </li>
        )}
        {shown.map(({id, series, date}) => (
          <li key={id} className='-mx-bleed'>
            <Link to='/upcoming' search={{series: series.key}} className={SECTION_ROW_LINK}>
              <SeriesTile series={series} />
              <span className='@container col-span-2 flex min-w-0 flex-wrap items-center gap-x-3'>
                <span className='min-w-0 flex-[1_1_6rem]'>
                  <span className='block truncate text-body'>{series.name}</span>
                  <span className='block truncate text-body-small text-muted-foreground'>
                    {when(date, today)}
                  </span>
                </span>
                <Figure
                  size='body'
                  longest={{text: signed(series, formatAmount(series))}}
                  className={cn('ml-auto numeric', series.direction === 'INCOME' && 'text-success')}
                >
                  {signed(series, formatAmount(series))}
                </Figure>
              </span>
            </Link>
          </li>
        ))}
      </SectionRows>
    </PageSection>
  );
}
