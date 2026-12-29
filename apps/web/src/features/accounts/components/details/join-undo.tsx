import {
  BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES,
  BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES,
  type BankAccount,
} from '@wisp/contracts';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {notice} from '@/components/core/notice';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {HttpError, errorCode} from '@/utils/api';
import {momentLabel} from '@/utils/day-labels';
import {offlineReason} from '@/utils/offline-reason';

import {useUndoJoin} from '../../api/use-undo-join';
import {useJoinOffer} from '../../hooks/use-join-offer';
import {SYNC_RUNNING} from '../../utils/join-copy';

const UNDO_FAILED = "Couldn't undo. Try again.";
const NOT_FOUND = "This join can't be undone any more.";

function whyRefused(error: unknown) {
  const code = errorCode(error, BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES);
  if (code) return BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES[code];
  return error instanceof HttpError && error.status === 404 ? NOT_FOUND : undefined;
}

export function JoinUndo({account}: {account: BankAccount}) {
  const [refused, setRefused] = useState<{undoId: string; why: string}>();
  const offer = useJoinOffer(account.joinUndo);
  const online = useIsOnline();
  const failure = useFailureInPlace([UNDO_FAILED, SYNC_RUNNING]);
  const {undoJoin, isPending} = useUndoJoin();
  const [trying, setTrying] = useState<typeof offer>(null);
  const waiting = offer && offer.undoId !== refused?.undoId ? offer : null;
  const offered = trying ?? waiting;

  const undo = async (one: NonNullable<typeof offer>) => {
    const {undoId} = one;
    setTrying(one);
    setRefused(undefined);
    const report = failure.attempt();
    try {
      await undoJoin(undoId);
      notice('The accounts are separate again', {id: `join-undone-${undoId}`});
    } catch (error) {
      const why = whyRefused(error);
      if (why) return setRefused({undoId, why});
      report(error, errorCode(error, ['sync_running']) ? {said: SYNC_RUNNING} : undefined);
    } finally {
      setTrying(null);
    }
  };

  const label = failure.failed ? 'Try again' : 'Undo join';
  const why = refused?.why ?? (!offered && failure.failed ? NOT_FOUND : undefined);

  if (!offered && !why) return null;
  return (
    <div className='flex flex-col gap-1.5 pb-4 text-detail text-ink-quiet'>
      {why && (
        <p role='alert' className='text-balance'>
          {why}
        </p>
      )}
      {offered && (
        <>
          <FailingLine failure={failure.inPlace}>
            Joined with an account you imported. You can undo this until{' '}
            {momentLabel(offered.until)}.
          </FailingLine>
          <Button
            variant='soft'
            className='self-start'
            busy={isPending}
            busyLabel='Undoing…'
            disabled={!online}
            onClick={() => void undo(offered)}
          >
            {online ? label : offlineReason('undo')}
          </Button>
        </>
      )}
    </div>
  );
}
