import {isFuture, parseISO} from 'date-fns';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {useAddDataReminder} from '../api/use-add-data-reminder';
import {REMINDER} from '../utils/first-setup-copy';

export function AddDataReminder() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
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
    <div className='mt-2 flex flex-wrap items-center justify-center gap-x-3 font-text text-detail text-ink-quiet wide:justify-start'>
      <FailingLine failure={failure.inPlace}>
        <span role='status'>{at && REMINDER.asked(at)}</span>
      </FailingLine>
      <span className={cn('flex', !at && 'order-first')}>
        <Button variant='text' busy={isPending} onClick={() => void change(!at)}>
          {at ? REMINDER.undo : REMINDER.ask}
        </Button>
      </span>
    </div>
  );
}
