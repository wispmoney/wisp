import {useRevokeAllSessions} from '../../api/use-revoke-all-sessions';
import {SettingsRowButton} from '../settings-group';
import {ConfirmActionDialog} from './confirm-action-dialog';

export function SessionRevokeAllDialog() {
  const {revokeAllSessions, isPending} = useRevokeAllSessions();

  return (
    <ConfirmActionDialog
      trigger={
        <SettingsRowButton
          label='Log out all other sessions'
          tone='destructive'
          data-testid='revoke-all-sessions-button'
        />
      }
      title='Log out other sessions'
      description='Log out every session except this one?'
      confirmLabel='Log out others'
      pendingLabel='Logging out...'
      confirmVariant='destructive'
      confirmTestId='revoke-all-sessions-button-confirm'
      isPending={isPending}
      onConfirm={revokeAllSessions}
      failureMessage='Other sessions could not be revoked. Try again.'
    />
  );
}
