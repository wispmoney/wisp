import type {RecurringSeriesLists} from '@wisp/contracts';
import {ChevronLeft, ChevronRight, Repeat} from 'lucide-react';
import {useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {IconButton} from '@/components/core/icon-button';
import {RowBones} from '@/components/core/row-bones';
import {StateBlock} from '@/components/core/state-block';
import {hiddenKeys} from '@/features/banking/utils/hidden-series';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {formatMonth, shiftMonth} from '@/utils/month';

import {useRecurringChanges} from '../api/use-recurring-changes';
import {changeRow} from '../utils/change-row';
import {SeriesRow, type SeriesRows} from './series-row';

type RecurringChangesProps = {
  month: string | undefined;
  firstMonth: string | undefined;
  lists: RecurringSeriesLists | undefined;
  today: string;
  onMonth: (month: string) => void;
  rows: SeriesRows;
};

export function RecurringChanges({
  month: asked,
  firstMonth,
  lists,
  today,
  onMonth,
  rows,
}: RecurringChangesProps) {
  const thisMonth = today.slice(0, 7);
  const month = asked && asked < thisMonth ? asked : thisMonth;
  const [stepped, setStepped] = useState(false);
  const step = (by: -1 | 1) => {
    setStepped(true);
    onMonth(shiftMonth(month, by));
  };
  return (
    <section aria-label={`Changes in ${formatMonth(month)}`}>
      <header className='flex items-center justify-between pt-3 pb-1'>
        <IconButton
          label='Previous month'
          icon={<ChevronLeft />}
          locked={!firstMonth || month <= firstMonth}
          onClick={() => step(-1)}
        />
        <h3 className='text-center font-text text-row text-ink'>{formatMonth(month)}</h3>
        <IconButton
          label='Next month'
          icon={<ChevronRight />}
          locked={month === thisMonth}
          onClick={() => step(1)}
        />
      </header>
      <p aria-live='polite' className='sr-only'>
        {stepped && formatMonth(month)}
      </p>
      <Changes key={month} month={month} lists={lists} today={today} rows={rows} />
    </section>
  );
}

function Changes({
  month,
  lists,
  today,
  rows,
}: Pick<RecurringChangesProps, 'lists' | 'today' | 'rows'> & {month: string}) {
  const read = useRecurringChanges(month, today);
  const failure = useHeldFailure(read);
  if (failure)
    return <FailedLoad size='page' showsCode title="Couldn't load the changes" failure={failure} />;
  if (!read.data)
    return (
      <div role='status' aria-label='Loading changes' aria-busy>
        <RowBones count={3} />
      </div>
    );
  const hidden = hiddenKeys(lists);
  const changes = read.data.changes.filter(({series}) => !hidden.has(series.key));
  if (changes.length === 0)
    return (
      <StateBlock
        icon={<Repeat />}
        title={`No changes in ${formatMonth(month, 'MMMM')}`}
        detail='Bills that are new, or whose price went up or down, show up here.'
      />
    );
  return (
    <ul aria-label='Changes'>
      {changes.map((change) => {
        const {detail, ...row} = changeRow(change, today);
        return (
          <SeriesRow
            key={`${change.kind} ${change.series.key}`}
            rows={rows}
            series={change.series}
            wrappingDetail={detail}
            {...row}
          />
        );
      })}
    </ul>
  );
}
