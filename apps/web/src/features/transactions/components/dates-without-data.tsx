import {Search} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {StateBlock} from '@/components/core/state-block';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {emptyPeriod} from '@/features/banking/utils/empty-period';
import {shownPeriod} from '@/features/banking/utils/shown-period';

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
  const until = to ?? today;
  const asked = shownPeriod({interval: 'custom', period: from || until, to: until}, calendar);
  const {pace, fetchStatus} = useSpendingReading(today, {accounts, period: asked.query});
  if (!pace && fetchStatus === 'fetching') return null;
  if (!pace) return otherwise;
  const isAfter = pace.lastCoveredDay !== null && from > pace.lastCoveredDay;
  const isMissing = asked.start === from && pace.spending === null;
  const empty = emptyPeriod(
    {...pace, isKnown: !isAfter && !isMissing},
    {start: from, end: until, interval: 'custom'},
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
