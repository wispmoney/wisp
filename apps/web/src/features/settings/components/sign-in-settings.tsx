import {useRef, useState} from 'react';

import {useTwoFactorEnabled} from '@/hooks/use-current-account';

import {PasswordChangeDialog} from './password-change/password-change-dialog';
import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';
import {TwoFactorDisableDialog} from './two-factor/two-factor-disable-dialog';
import {TwoFactorSetupDialog} from './two-factor/two-factor-setup-dialog';

export function SignInSettings() {
  const twoFactorEnabled = useTwoFactorEnabled();
  // Which dialog opened is fixed at opening: turning two-factor authentication on flips the row while its backup codes still show.
  const [dialog, setDialog] = useState<'setup' | 'disable'>('setup');
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(0);
  const row = useRef<HTMLButtonElement>(null);

  const changeOpen = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) row.current?.focus();
  };

  return (
    <SettingsGroup id='sign-in-heading' title='Login'>
      <SettingsList>
        <PasswordChangeDialog
          trigger={
            <SettingsRowButton
              id='setting-password'
              label='Password'
              data-testid='change-password-button'
            />
          }
        />
        <SettingsRowButton
          ref={row}
          id='setting-two-factor'
          label='Two-factor authentication'
          value={twoFactorEnabled ? <span className='text-success'>On</span> : 'Off'}
          data-testid='two-factor-button'
          onClick={() => {
            setOpening((count) => count + 1);
            setDialog(twoFactorEnabled ? 'disable' : 'setup');
            setOpen(true);
          }}
        />
      </SettingsList>
      {dialog === 'setup' ? (
        <TwoFactorSetupDialog key={opening} open={open} onOpenChange={changeOpen} />
      ) : (
        <TwoFactorDisableDialog key={opening} open={open} onOpenChange={changeOpen} />
      )}
    </SettingsGroup>
  );
}
