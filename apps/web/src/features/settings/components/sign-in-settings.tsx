import {useRef, useState} from 'react';

import {useTwoStepEnabled} from '@/hooks/use-current-account';

import {PasswordChangeDialog} from './password-change/password-change-dialog';
import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';
import {TwoStepDisableDialog} from './two-step/two-step-disable-dialog';
import {TwoStepSetupDialog} from './two-step/two-step-setup-dialog';

export function SignInSettings() {
  const twoStepEnabled = useTwoStepEnabled();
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
          trigger={<SettingsRowButton label='Password' data-testid='change-password-button' />}
        />
        <SettingsRowButton
          ref={row}
          label='Two-factor authentication'
          value={twoStepEnabled ? <span className='text-success'>On</span> : 'Off'}
          data-testid='two-step-button'
          onClick={() => {
            setOpening((count) => count + 1);
            setDialog(twoStepEnabled ? 'disable' : 'setup');
            setOpen(true);
          }}
        />
      </SettingsList>
      {dialog === 'setup' ? (
        <TwoStepSetupDialog key={opening} open={open} onOpenChange={changeOpen} />
      ) : (
        <TwoStepDisableDialog key={opening} open={open} onOpenChange={changeOpen} />
      )}
    </SettingsGroup>
  );
}
