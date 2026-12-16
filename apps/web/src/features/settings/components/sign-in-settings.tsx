import {format, parseISO} from 'date-fns';
import {useRef, useState} from 'react';

import {PropertyList} from '@/components/shared/property-list';
import {useCurrentAccount, useTwoFactorEnabled} from '@/hooks/use-current-account';

import {ChangeRow} from './change-row';
import {PasswordChangeForm} from './password-change/password-change-form';
import {TwoFactorDisableDialog} from './two-factor/two-factor-disable-dialog';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {useSettingsForm} from './use-settings-form';

export function SignInSettings() {
  const twoFactorEnabled = useTwoFactorEnabled();
  const passwordChangedAt = useCurrentAccount({skipFetch: true}).currentAccount?.passwordChangedAt;
  const form = useSettingsForm();
  const [disabling, setDisabling] = useState(false);
  const [opening, setOpening] = useState(0);
  const twoFactorButton = useRef<HTMLButtonElement>(null);

  const changeDisabling = (open: boolean) => {
    setDisabling(open);
    if (!open) twoFactorButton.current?.focus();
  };

  return (
    <>
      <PropertyList>
        <ChangeRow
          id='setting-password'
          label='Password'
          data-testid='change-password-button'
          onChange={(event) =>
            form.open(
              {title: 'Change password', content: <PasswordChangeForm />},
              event.currentTarget,
            )
          }
        >
          {passwordChangedAt ? (
            `Last changed ${format(parseISO(passwordChangedAt), 'd MMM yyyy')}`
          ) : (
            <span aria-hidden='true' className='tracking-widest text-muted-foreground'>
              ••••••••
            </span>
          )}
        </ChangeRow>
        <ChangeRow
          id='setting-two-factor'
          label='Two-factor'
          action={twoFactorEnabled ? 'Turn off' : 'Turn on'}
          actionLabel={`${twoFactorEnabled ? 'Turn off' : 'Turn on'} two-factor authentication`}
          actionRef={twoFactorButton}
          data-testid='two-factor-button'
          onChange={(event) => {
            if (twoFactorEnabled) {
              setOpening((count) => count + 1);
              setDisabling(true);
            } else {
              form.open(
                {title: 'Two-factor setup', content: <TwoFactorSetupForm />},
                event.currentTarget,
              );
            }
          }}
        >
          <span data-testid='two-factor-state'>{twoFactorEnabled ? 'On' : 'Off'}</span>
        </ChangeRow>
      </PropertyList>
      <TwoFactorDisableDialog key={opening} open={disabling} onOpenChange={changeDisabling} />
    </>
  );
}
