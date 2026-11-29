import {PasswordChangeDialog} from './password-change/password-change-dialog';
import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';

/** The password; it works even when the session list can't load. */
export function SignInSettings() {
  return (
    <SettingsGroup id='sign-in-heading' title='Sign-in'>
      <SettingsList>
        <PasswordChangeDialog
          trigger={<SettingsRowButton label='Password' data-testid='change-password-button' />}
        />
      </SettingsList>
    </SettingsGroup>
  );
}
