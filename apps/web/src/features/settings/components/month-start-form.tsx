import {useState} from 'react';

import {DayGrid} from '@/components/core/day-grid';
import {HoldRoom} from '@/components/core/hold-room';
import {LayerIntro} from '@/components/core/layer-intro';
import {periodAround} from '@/features/banking/utils/report-period';
import {useLocalDate} from '@/hooks/use-local-date';
import {rangeLabel} from '@/utils/day-labels';

import {MONTH_START_SAVE_FAILED, useUpdateMonthStart} from '../api/use-patch-account';
import {FormButtons} from './form-buttons';
import {SettingsForm} from './settings-form';
import {useFormFailure} from './use-form-failure';
import {useSettingsForm} from './use-settings-form';

const LAST_DAY = 31;
const DAYS_IN_EVERY_MONTH = 28;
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
    <SettingsForm
      className='gap-3'
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <LayerIntro>Months of spending and income run from this day.</LayerIntro>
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
      <p role='status' className='text-center font-text text-copy text-ink-soft'>
        <HoldRoom as='text' room={[SHORTER_MONTH]}>
          {day > DAYS_IN_EVERY_MONTH && SHORTER_MONTH}
        </HoldRoom>
      </p>
      <FormButtons failure={failure.inPlace} busy={isPending} busyLabel='Saving…' submit='Save' />
    </SettingsForm>
  );
}
