import {differenceInCalendarDays, format} from 'date-fns';
import {ChevronRight} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {FittingText} from '@/components/core/fitting-text';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {useOpenerLinks} from '@/hooks/use-opener';
import {withoutIbans} from '@/utils/account-numbers';
import {parseCalendarDate} from '@/utils/month';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import {HomeSection} from './home-section';

function when(date: string, today: string) {
  const day = parseCalendarDate(date);
  const ahead = differenceInCalendarDays(day, parseCalendarDate(today));
  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return format(day, 'EEE d MMM');
}

export function ComingUp({
  items,
  more,
  today,
  awaited,
}: {
  items: readonly MonthItem[];
  more: number;
  today: string;
  awaited: (item: MonthItem) => string[];
}) {
  const linkFrom = useOpenerLinks('coming');
  const list = useRememberedRoom<HTMLUListElement>('dueRoom', items.length > 0);
  if (items.length === 0) return null;
  return (
    <HomeSection part='coming' action={<UpcomingLink more={more} />}>
      <RowList ref={list}>
        {items.map((item) => {
          const {id, series, date, kind} = item;
          const banks = awaited(item);
          const amount = signed(series, formatAmount(series));
          const detail = () => {
            if (kind === 'late') return <span className='text-attention'>Late</span>;
            return banks.length > 0 ? <FittingText texts={noDataYet(banks)} /> : when(date, today);
          };
          return (
            <li key={id}>
              <RowLink
                {...linkFrom(id, {to: '/upcoming', search: {series: series.key}})}
                leading={<SeriesMark series={series} />}
                title={withoutIbans(series.name)}
                detail={detail()}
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

export function UpcomingLink({more}: {more: number}) {
  const linkFrom = useOpenerLinks('coming');
  return (
    <TextLink {...linkFrom('all', {to: '/upcoming'})} trailingIcon={<ChevronRight aria-hidden />}>
      {more > 0 ? `${more} more` : 'All'}
    </TextLink>
  );
}
