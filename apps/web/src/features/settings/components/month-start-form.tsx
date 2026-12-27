import {useState} from 'react';

import {DayGrid} from '@/components/core/day-grid';
import {periodAround} from '@/features/banking/utils/report-period';
import {useLocalDate} from '@/hooks/use-local-date';
import {rangeLabel} from '@/utils/day-labels';

import {MONTH_START_SAVE_FAILED, useUpdateMonthStart} from '../api/use-patch-account';
import {FormButtons} from './form-buttons';
import {useFormFailure} from './use-form-failure';
import {useSettingsForm} from './use-settings-form';

const LAST_DAY = 31;
const DAYS_IN_EVERY_MONTH = 28;
const EVERY_MONTH = 'Months of spending and income run from this day.';
const SHORTER_MONTH = 'A shorter month starts on its last day.';

export function MonthStartForm({saved}: {saved: number}) {
  const today = useLocalDate();
  const {close} = useSettingsForm();
  const {updateMonthStart, isPending} = useUpdateMonthStart();
  const [day, setDay] = useState(saved);
  const failure = useFormFailure(MONTH_START_SAVE_FAILED, day);

  const save = async () => {
    if (day === saved && !failure.mayHaveSaved()) return close();
    const reportFailure = failure.attempt();
    try {
      await updateMonthStart(day);
      close();
    } catch (error) {
      reportFailure(error);
    }
  };

  const {from, to} = periodAround('month', today, day);
  return (
    <form
      className='grid grid-cols-1 gap-3'
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p role='status' className='text-center font-text text-choice text-ink tabular-nums'>
        <span className='block text-detail text-ink-quiet'>This month</span>
        {rangeLabel(from, to)}
      </p>
      <DayGrid
        label='Month start'
        last={LAST_DAY}
        value={day}
        busy={isPending}
        onValueChange={setDay}
      />
      <FormButtons
        failure={failure.inPlace}
        line={<span role='status'>{day > DAYS_IN_EVERY_MONTH ? SHORTER_MONTH : EVERY_MONTH}</span>}
        busy={isPending}
        busyLabel='Saving…'
        submit='Save'
        leave={isPending ? 'Close' : 'Cancel'}
        onLeave={close}
      />
    </form>
  );
}
