import {useQuery} from '@tanstack/react-query';
import {
  BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES,
  BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES,
  type BankAccount,
} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {notice} from '@/components/core/notice';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {errorCode} from '@/utils/api';
import {momentLabel} from '@/utils/day-labels';
import {offlineReason} from '@/utils/offline-reason';
import {HttpError} from '@/utils/request-errors';

import {useUndoJoin} from '../../api/use-undo-join';
import {type JoinOffer, useJoinOffer} from '../../hooks/use-join-offer';
import {SYNC_RUNNING} from '../../utils/join-copy';

const UNDO_FAILED = "Couldn't undo. Try again.";
const NOT_FOUND = "This join can't be undone any more.";

function whyRefused(error: unknown) {
  const code = errorCode(error, BANK_ACCOUNT_JOIN_UNDO_ERROR_CODES);
  if (code) return BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES[code];
  return error instanceof HttpError && error.status === 404 ? NOT_FOUND : undefined;
}

const tellUndone = ({undoId}: JoinOffer) =>
  notice('The accounts are separate again', {id: `join-undone-${undoId}`});

export function JoinUndo({account}: {account: BankAccount}) {
  const offer = useJoinOffer(account.joinUndo);
  const [sending, setSending] = useState<JoinOffer | null>(null);
  const [failed, setFailed] = useState<JoinOffer | null>(null);
  const [refused, setRefused] = useState<{undoId: string; why: string} | null>(null);
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const isOffered = failed?.undoId === account.joinUndo?.undoId && offer !== null;
  const [undone, setUndone] = useState<JoinOffer | null>(null);
  if (failed && !isOffered) {
    const isBack = connections?.some(({bankAccounts}) =>
      bankAccounts.some(({id}) => id === failed.importedAccountId),
    );
    setFailed(null);
    if (isBack) setUndone(failed);
    else setRefused({undoId: failed.undoId, why: NOT_FOUND});
  }
  useEffect(() => {
    if (undone) tellUndone(undone);
  }, [undone]);

  const shown = sending ?? (offer?.undoId === refused?.undoId ? null : offer);
  if (!shown && !refused) return null;
  return (
    <div className='flex flex-col gap-1.5 pb-4 text-detail text-ink-quiet'>
      {refused && (
        <p role='alert' className='text-pretty'>
          {refused.why}
        </p>
      )}
      {shown && (
        <Offered
          key={shown.undoId}
          offer={shown}
          onSend={() => {
            setSending(shown);
            setFailed(null);
            setRefused(null);
          }}
          onRefused={(why) => setRefused({undoId: shown.undoId, why})}
          onFailed={() => setFailed(shown)}
          onAnswer={() => setSending(null)}
        />
      )}
    </div>
  );
}

function Offered({
  offer,
  onSend,
  onRefused,
  onFailed,
  onAnswer,
}: {
  offer: JoinOffer;
  onSend: () => void;
  onRefused: (why: string) => void;
  onFailed: () => void;
  onAnswer: () => void;
}) {
  const online = useIsOnline();
  const failure = useFailureInPlace([UNDO_FAILED, SYNC_RUNNING]);
  const {undoJoin, isPending} = useUndoJoin();
  const undo = async () => {
    onSend();
    const report = failure.attempt();
    try {
      await undoJoin(offer);
      tellUndone(offer);
    } catch (error) {
      const why = whyRefused(error);
      if (why) return onRefused(why);
      report(error, errorCode(error, ['sync_running']) ? {said: SYNC_RUNNING} : undefined);
      onFailed();
    } finally {
      onAnswer();
    }
  };
  const label = failure.failed ? 'Try again' : 'Undo join';
  return (
    <>
      <FailingLine failure={failure.inPlace}>
        Joined with an account you imported. You can undo this until {momentLabel(offer.until)}.
      </FailingLine>
      <Button
        variant='soft'
        className='self-start'
        busy={isPending}
        busyLabel='Undoing…'
        disabled={!online}
        onClick={() => void undo()}
      >
        {online ? label : offlineReason('undo')}
      </Button>
    </>
  );
}
