import {SettingsList, SettingsRowButton} from '../settings-group';
import {AccountDeleteDialog} from './account-delete-dialog';

export function AccountDelete() {
  return (
    <section aria-label='Delete account'>
      <SettingsList>
        <AccountDeleteDialog>
          <SettingsRowButton
            id='setting-delete-account'
            label='Delete account'
            value='Permanently deletes all your bank data.'
            tone='destructive'
            data-testid='delete-account-button'
          />
        </AccountDeleteDialog>
      </SettingsList>
    </section>
  );
}
