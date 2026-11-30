import {PasswordChangeDialog} from './password-change/password-change-dialog';
import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';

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
