import type {RecurringSeriesLists} from '@wisp/contracts';
import {EyeOff} from 'lucide-react';

import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {StateBlock} from '@/components/core/state-block';
import {TabPanel, Tabs} from '@/components/core/tabs';
import {pastSeries} from '@/features/banking/utils/recurring-month';
import type {Failure} from '@/hooks/use-held-failure';

import type {RecurringSearch, RecurringView} from '../types/recurring-search';
import {AllPayments, AllPaymentsBones, PastRow} from './all-payments';
import {RecurringChanges} from './recurring-changes';
import type {SeriesRows} from './series-row';

const VIEWS = [
  {value: 'all', label: 'All'},
  {value: 'changes', label: 'Changes'},
  {value: 'hidden', label: 'Hidden'},
] as const satisfies {value: RecurringView; label: string}[];

export type AllRecurringProps = {
  view: RecurringView;
  month: string | undefined;
  lists: RecurringSeriesLists | undefined;
  failure: Failure | undefined;
  today: string;
  onShow: (next: Pick<RecurringSearch, 'view' | 'month'>) => void;
  rows: SeriesRows;
};

type ListProps = {lists: RecurringSeriesLists; today: string; rows: SeriesRows};

function firstMonthOf({expenses, income}: RecurringSeriesLists) {
  const [first] = [...expenses.series, ...income.series].map(({firstDate}) => firstDate).sort();
  return first?.slice(0, 7);
}

function HiddenPayments({lists, today, rows}: ListProps) {
  const {hidden} = pastSeries(lists);
  if (hidden.length === 0)
    return (
      <StateBlock
        icon={<EyeOff />}
        title='Nothing hidden'
        detail='Payments you hide from recurring bills and totals show up here.'
      />
    );
  return (
    <ul aria-label='Hidden' className='pt-3'>
      {hidden.map((series) => (
        <PastRow key={series.key} series={series} today={today} rows={rows} />
      ))}
    </ul>
  );
}

const HiddenBones = () => (
  <div role='status' aria-label='Loading recurring payments' aria-busy className='pt-3'>
    <RowBones count={2} />
  </div>
);

export function AllRecurring({
  view,
  month,
  lists,
  failure,
  today,
  onShow,
  rows,
}: AllRecurringProps) {
  const failed = failure && (
    <FailedLoad size='page' showsCode title="Couldn't load recurring payments" failure={failure} />
  );
  const list = {today, rows};
  return (
    <Tabs
      label='Recurring payments'
      value={view}
      onValueChange={(next) => onShow({view: next as RecurringView})}
      items={VIEWS}
    >
      <TabPanel value='all' tabIndex={-1}>
        {failed ?? (lists ? <AllPayments lists={lists} {...list} /> : <AllPaymentsBones />)}
      </TabPanel>
      <TabPanel value='changes' tabIndex={-1}>
        {failed ?? (
          <RecurringChanges
            month={month}
            lists={lists}
            firstMonth={lists && firstMonthOf(lists)}
            onMonth={(next) => onShow({month: next})}
            {...list}
          />
        )}
      </TabPanel>
      <TabPanel value='hidden' tabIndex={-1}>
        {failed ?? (lists ? <HiddenPayments lists={lists} {...list} /> : <HiddenBones />)}
      </TabPanel>
    </Tabs>
  );
}
