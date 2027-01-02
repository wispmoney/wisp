import {ADD_DATA_REMINDER_DAYS, DEMO_ERROR_MESSAGES} from '@wisp/contracts';
import {addDays, isFuture, parseISO} from 'date-fns';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {useCurrentAccount, useLockedInDemo} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {useAddDataReminder} from '../api/use-add-data-reminder';
import {REMINDER} from '../utils/first-setup-copy';

export function AddDataReminder() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const isLocked = useLockedInDemo('PUT /accounts/me/add-data-reminder');
  const {mutateAsync, isPending} = useAddDataReminder();
  const at = currentAccount?.addDataReminderAt ?? null;
  const failure = useFailureInPlace(at ? REMINDER.undoFailed : REMINDER.askFailed);
  const isOver = at !== null && !isFuture(parseISO(at));
  if (!currentAccount?.setupDoneAt || isOver) return null;

  const change = async (wanted: boolean) => {
    const report = failure.attempt();
    try {
      await mutateAsync(wanted);
    } catch (error) {
      report(error);
    }
  };
  return (
    <div className='mt-2 text-center font-text text-detail text-ink-quiet wide:text-left'>
      <HoldRoom room={[<Asked key='asked' at={at ?? inThreeDays()} />]}>
        <Line isApart={at !== null}>
          <span role='status'>{at && REMINDER.asked(at)}</span>
          <Button
            variant='text'
            disabled={isLocked}
            busy={isPending}
            onClick={() => void change(!at)}
          >
            {at ? REMINDER.undo : REMINDER.ask}
          </Button>
        </Line>
      </HoldRoom>
      <FailingLine failure={failure.inPlace}>
        {isLocked ? DEMO_ERROR_MESSAGES.needs_real_account : null}
      </FailingLine>
    </div>
  );
}

const inThreeDays = () => addDays(new Date(), ADD_DATA_REMINDER_DAYS).toISOString();

const Line = ({isApart, children}: {isApart: boolean; children: ReactNode}) => (
  <div
    className={cn(
      'flex flex-wrap items-center justify-center wide:justify-start',
      isApart && 'gap-x-3',
    )}
  >
    {children}
  </div>
);

const Asked = ({at}: {at: string}) => (
  <Line isApart>
    <span>{REMINDER.asked(at)}</span>
    <Button variant='text' tabIndex={-1}>
      {REMINDER.undo}
    </Button>
  </Line>
);
