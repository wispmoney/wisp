import {TextAction} from '@/components/shared/text-action';

import {useRevokeAllSessions} from '../../api/use-revoke-all-sessions';
import {ConfirmActionDialog} from './confirm-action-dialog';

export function SessionRevokeAllDialog() {
  const {revokeAllSessions, isPending} = useRevokeAllSessions();

  return (
    <ConfirmActionDialog
      trigger={
        <TextAction
          className='-my-1 -mr-2 shrink-0 max-sm:-my-3 pointer-coarse:-my-3'
          data-testid='revoke-all-sessions-button'
        >
          Log out other devices
        </TextAction>
      }
      title='Log out other devices'
      description='Log out every device except this one?'
      confirmLabel='Log out others'
      pendingLabel='Logging out…'
      confirmVariant='destructive'
      confirmTestId='revoke-all-sessions-button-confirm'
      isPending={isPending}
      onConfirm={revokeAllSessions}
      failureMessage="Couldn't log out the other devices. Try again."
    />
  );
}
