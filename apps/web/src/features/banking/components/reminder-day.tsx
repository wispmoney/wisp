import {IMPORT_REMINDER_LAST_DAY} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';
import {type Ref, useState} from 'react';

import {Button} from '@/components/core/button';
import {DayGrid} from '@/components/core/day-grid';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {useIsOnline} from '@/hooks/use-connection';
import {offlineReason} from '@/utils/offline-reason';
import {ordinal} from '@/utils/ordinal';

const OFFLINE = offlineReason('save');

export function ReminderDay({
  day,
  saving,
  locked,
  onChange,
  ref,
}: {
  day: number | null;
  saving: boolean;
  locked: boolean;
  onChange: (day: number) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const online = useIsOnline();
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        ref={ref}
        variant='text'
        trailingIcon={<ChevronDown aria-hidden />}
        busy={saving}
        busyLabel='Saving…'
        locked={locked}
        aria-haspopup='dialog'
        aria-expanded={open}
        onClick={({currentTarget}) => {
          setOpener(currentTarget);
          setOpen(!open);
        }}
      >
        {day === null ? 'Send on different days' : `Send on the ${ordinal(day)}`}
      </Button>
      <Layer open={open} title='Day of the month' opener={opener} onClose={() => setOpen(false)}>
        <div className='pt-2'>
          <DayGrid
            arrowsOnlyMove
            busy={locked || !online}
            label='Day of the month'
            last={IMPORT_REMINDER_LAST_DAY}
            value={day}
            onValueChange={(next) => {
              setOpen(false);
              onChange(next);
            }}
          />
          <p role='status' className='-mb-2 pt-0.5 text-detail text-ink-quiet'>
            <HoldRoom as='text' room={[OFFLINE]}>
              {!online && OFFLINE}
            </HoldRoom>
          </p>
        </div>
      </Layer>
    </>
  );
}
