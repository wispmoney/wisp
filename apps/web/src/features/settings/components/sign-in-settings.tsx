import {type MouseEvent, useRef, useState} from 'react';

import {PROPERTY_VALUE_HEIGHT, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

import {PasswordChangeForm} from './password-change/password-change-form';
import {TwoFactorDisableDialog} from './two-factor/two-factor-disable-dialog';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {useSettingsForm} from './use-settings-form';

export function SignInSettings() {
  const twoFactorEnabled = useTwoFactorEnabled();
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
            <span
              aria-hidden='true'
              className='overflow-hidden tracking-widest whitespace-nowrap text-muted-foreground'
            >
              ••••••••
            </span>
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
      </PropertyList>
      <div
        id='setting-two-factor'
        className={cn(
          'flex items-center justify-between gap-4 border-b border-border/60 py-1.5',
          PROPERTY_VALUE_HEIGHT,
        )}
      >
        <span className='min-w-0 text-body font-medium'>Two-factor authentication</span>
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
      <TwoFactorDisableDialog key={opening} open={disabling} onOpenChange={changeDisabling} />
    </>
  );
}
