import {Search} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {StateBlock} from '@/components/core/state-block';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {emptyPeriod} from '@/features/banking/utils/empty-period';

type Dates = {from?: string; to?: string};

type DatesWithoutDataProps = {
  dates: Dates;
  accounts: string[] | undefined;
  onDates: (dates: Dates) => void;
  onAllDates: () => void;
  otherwise: ReactNode;
};

export function DatesWithoutData({
  dates: {from = '', to},
  accounts,
  onDates,
  onAllDates,
  otherwise,
}: DatesWithoutDataProps) {
  const calendar = useCalendar();
  const {today} = calendar;
  const {pace, fetchStatus} = useSpendingReading(today, {
    accounts,
    period: {interval: 'month', period: today},
  });
  if (!pace && fetchStatus === 'fetching') return null;
  const {firstDate = null, lastCoveredDay = null} = pace ?? {};
  const isKnown = !lastCoveredDay || from <= lastCoveredDay;
  const empty = emptyPeriod(
    {firstDate, lastCoveredDay, isKnown},
    {start: from, end: to ?? today, interval: 'custom'},
    calendar,
    {isAwaited: false},
  );
  if (!empty?.goTo) return otherwise;
  const {start, end, name} = empty.goTo;
  return (
    <StateBlock
      icon={<Search />}
      title={empty.title}
      detail={empty.detail}
      action={
        <>
          <Button
            variant='text'
            onClick={() => onDates({from: start, to: end > today ? today : end})}
          >
            Show {name}
          </Button>
          <Button variant='text' onClick={onAllDates}>
            Show all dates
          </Button>
        </>
      }
    />
  );
}
