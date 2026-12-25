import {differenceInCalendarDays, format} from 'date-fns';
import {ChevronRight, CircleAlert} from 'lucide-react';
import {useLayoutEffect, useRef} from 'react';

import {TextLink} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {FittingText} from '@/components/core/fitting-text';
import {Mark} from '@/components/core/mark';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {parseCalendarDate} from '@/utils/month';

import {useHomeLinks} from '../hooks/use-home-opener';
import {DUE_ROWS} from '../utils/due-soon';
import {rememberSectionCounts, roomOf} from '../utils/section-counts';
import {HomeSection} from './home-section';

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
  awaited,
}: {
  late: number;
  coming: readonly MonthItem[];
  today: string;
  awaited: (item: MonthItem) => string[];
}) {
  const linkFrom = useHomeLinks('coming');
  const list = useRef<HTMLUListElement>(null);
  const shown = coming.slice(0, DUE_ROWS - (late > 0 ? 1 : 0));
  const more = coming.length - shown.length;
  const count = shown.length + (late > 0 ? 1 : 0);
  useLayoutEffect(() => {
    rememberSectionCounts({dueRoom: roomOf(list.current)});
  });
  if (count === 0) return null;
  return (
    <HomeSection
      part='coming'
      action={
        <TextLink {...linkFrom('all', {to: '/upcoming'})}>
          {more > 0 ? `${more} more` : 'All'}
          <ChevronRight aria-hidden />
        </TextLink>
      }
    >
      <RowList ref={list} columns={2}>
        {late > 0 && (
          <li>
            <RowLink
              {...linkFrom('late', {to: '/upcoming'})}
              leading={<Mark icon={<CircleAlert />} tone='var(--color-attention)' />}
              title={countLabel(late, 'late payment')}
              attention
            />
          </li>
        )}
        {shown.map((item) => {
          const {id, series, date} = item;
          const banks = awaited(item);
          const amount = signed(series, formatAmount(series));
          return (
            <li key={id}>
              <RowLink
                {...linkFrom(id, {to: '/upcoming', search: {series: series.key}})}
                leading={<SeriesMark series={series} />}
                title={series.name}
                detail={
                  banks.length > 0 ? <FittingText texts={noDataYet(banks)} /> : when(date, today)
                }
                value={
                  <Figure size='amount' longest={{text: amount}}>
                    {amount}
                  </Figure>
                }
                incoming={series.direction === 'INCOME'}
              />
            </li>
          );
        })}
      </RowList>
    </HomeSection>
  );
}
