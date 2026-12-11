import {format, parseISO} from 'date-fns';
import {type MouseEvent, useRef, useState} from 'react';

import {PropertyList, PropertyRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
import {useCurrentAccount, useTwoFactorEnabled} from '@/hooks/use-current-account';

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
        <PropertyRow id='setting-password' label='Password'>
          <div className='flex min-w-0 items-center justify-between gap-2'>
            {passwordChangedAt ? (
              <span className='truncate'>
                Last changed {format(parseISO(passwordChangedAt), 'd MMM yyyy')}
              </span>
            ) : (
              <span
                aria-hidden='true'
                className='overflow-hidden tracking-widest whitespace-nowrap text-muted-foreground'
              >
                ••••••••
              </span>
            )}
            <TextAction
              className='-mr-2 shrink-0'
              aria-label='Change password'
              data-testid='change-password-button'
              onClick={(event: MouseEvent<HTMLButtonElement>) =>
                form.open(
                  {title: 'Change password', content: <PasswordChangeForm />},
                  event.currentTarget,
                )
              }
            >
              Change
            </TextAction>
          </div>
        </PropertyRow>
        <PropertyRow id='setting-two-factor' label='Two-factor authentication'>
          <div className='flex min-w-0 items-center justify-between gap-2'>
            <span className='truncate' data-testid='two-factor-state'>
              {twoFactorEnabled ? 'On' : 'Off'}
            </span>
            <TextAction
              ref={twoFactorButton}
              className='-mr-2 shrink-0'
              aria-label={`${twoFactorEnabled ? 'Turn off' : 'Turn on'} two-factor authentication`}
              data-testid='two-factor-button'
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                if (twoFactorEnabled) {
                  setOpening((count) => count + 1);
                  setDisabling(true);
                } else {
                  form.open(
                    {title: 'Turn on two-factor authentication', content: <TwoFactorSetupForm />},
                    event.currentTarget,
                  );
                }
              }}
            >
              {twoFactorEnabled ? 'Turn off' : 'Turn on'}
            </TextAction>
          </div>
        </PropertyRow>
      </PropertyList>
      <TwoFactorDisableDialog key={opening} open={disabling} onOpenChange={changeDisabling} />
    </>
  );
}
