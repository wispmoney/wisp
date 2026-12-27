import {useRef, useState} from 'react';

import {DayGrid} from '@/components/core/day-grid';
import {FailingLine} from '@/components/core/gives-way';
import {Layer} from '@/components/core/layer';
import {CommitButton} from '@/components/shared/commit-button';
import {SavingRow} from '@/components/shared/saving-row';
import {periodAround} from '@/features/banking/utils/report-period';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useLocalDate} from '@/hooks/use-local-date';
import {rangeLabel} from '@/utils/day-labels';
import {ordinal} from '@/utils/ordinal';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {MONTH_START_SAVE_FAILED, useUpdateMonthStart} from '../api/use-patch-account';

const LABEL = 'Month start';
const LAST_DAY = 31;
const DAYS_IN_EVERY_MONTH = 28;
const EVERY_MONTH = 'Months of spending and income run from this day.';
const SHORTER_MONTH = 'A shorter month starts on its last day.';

export function MonthStartRow({saved}: {saved: number}) {
  const today = useLocalDate();
  const {updateMonthStart, isPending} = useUpdateMonthStart();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(saved);
  const mayDiffer = useRef(false);
  const {inPlace, giveWay, trackOpen, attempt} = useFailureReport(MONTH_START_SAVE_FAILED);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    trackOpen(next);
  };
  const save = async () => {
    if (day === saved && !mayDiffer.current) return changeOpen(false);
    const reportFailure = attempt();
    try {
      await updateMonthStart(day);
      mayDiffer.current = false;
      changeOpen(false);
    } catch (error) {
      mayDiffer.current ||= isUnconfirmed(error);
      reportFailure(error);
    }
  };

  const {from, to} = periodAround('month', today, day);
  return (
    <>
      <SavingRow
        data-setting='month-start'
        label={LABEL}
        value={ordinal(saved)}
        saving={isPending}
        onOpen={({currentTarget}) => {
          setDay(saved);
          setOpener(currentTarget);
          changeOpen(true);
        }}
      />
      <Layer
        open={open}
        title={LABEL}
        opener={opener}
        onClose={() => changeOpen(false)}
        footer={
          <CommitButton busy={isPending} failure={null} onClick={() => void save()}>
            {inPlace.text === undefined ? 'Save' : 'Try again'}
          </CommitButton>
        }
      >
        <div className='flex flex-col gap-3 pt-1 pb-1 font-text'>
          <p role='status' className='text-center text-choice text-ink tabular-nums'>
            <span className='block text-detail text-ink-quiet'>This month</span>
            {rangeLabel(from, to)}
          </p>
          <DayGrid
            label={LABEL}
            last={LAST_DAY}
            value={day}
            busy={isPending}
            onValueChange={(next) => {
              giveWay();
              setDay(next);
            }}
          />
          <div className='text-detail text-pretty text-ink-quiet'>
            <FailingLine
              failure={{
                text: inPlace.text,
                room: [...inPlace.room, EVERY_MONTH, SHORTER_MONTH],
              }}
            >
              <span role='status'>{day > DAYS_IN_EVERY_MONTH ? SHORTER_MONTH : EVERY_MONTH}</span>
            </FailingLine>
          </div>
        </div>
      </Layer>
    </>
  );
}
