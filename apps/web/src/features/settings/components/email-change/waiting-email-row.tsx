import type {PendingEmailChange} from '@wisp/contracts';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyControl} from '@/components/core/property-row';
import {EmailAddress} from '@/components/shared/email-address';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {momentLabel} from '@/utils/day-labels';
import {offlineReason} from '@/utils/offline-reason';

import {CANCEL_EMAIL_CHANGE_FAILED, useCancelEmailChange} from '../../api/use-pending-email-change';

const OFFLINE = offlineReason('cancel');

export function WaitingEmailRow({
  waiting: {email, expiresAt},
  onCancelled,
}: {
  waiting: NonNullable<PendingEmailChange['pending']>;
  onCancelled: () => void;
}) {
  const {cancelEmailChange, isPending} = useCancelEmailChange();
  const {inPlace, failed, attempt} = useFailureInPlace(CANCEL_EMAIL_CHANGE_FAILED);
  const online = useIsOnline();

  const cancel = async () => {
    const reportFailure = attempt();
    try {
      await cancelEmailChange();
      onCancelled();
    } catch (error) {
      reportFailure(error);
    }
  };
  const waits = `Waiting for confirmation until ${momentLabel(Date.parse(expiresAt))}`;
  return (
    <div className='@container/rows'>
      <PropertyControl
        label={<EmailAddress>{email}</EmailAddress>}
        detail={
          <FailingLine failure={online ? inPlace : {...inPlace, text: undefined}}>
            <HoldRoom as='text' room={[waits, OFFLINE]}>
              {online ? waits : OFFLINE}
            </HoldRoom>
          </FailingLine>
        }
        control={
          <Button
            variant='text'
            bleeds='end'
            busy={isPending}
            busyLabel='Cancelling…'
            failed={failed}
            locked={!online}
            onClick={() => void cancel()}
          >
            Cancel change
          </Button>
        }
      />
    </div>
  );
}
