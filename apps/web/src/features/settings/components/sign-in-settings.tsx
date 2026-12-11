import {type MouseEvent, useRef, useState} from 'react';

import {PropertyList, PropertyRow} from '@/components/shared/property-list';
import {SwitchRow} from '@/components/shared/switch-row';
import {TextAction} from '@/components/shared/text-action';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';

import {PasswordChangeForm} from './password-change/password-change-form';
import {TwoFactorDisableDialog} from './two-factor/two-factor-disable-dialog';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {useSettingsForm} from './use-settings-form';

export function SignInSettings() {
  const twoFactorEnabled = useTwoFactorEnabled();
  const form = useSettingsForm();
  const [disabling, setDisabling] = useState(false);
  const [opening, setOpening] = useState(0);
  const twoFactorRow = useRef<HTMLDivElement>(null);
  const twoFactorSwitch = () =>
    twoFactorRow.current?.querySelector<HTMLElement>('[role="switch"]') ?? undefined;

  const changeDisabling = (open: boolean) => {
    setDisabling(open);
    if (!open) twoFactorSwitch()?.focus();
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
      <div ref={twoFactorRow} id='setting-two-factor'>
        <SwitchRow
          flush
          label='Two-factor authentication'
          status={
            twoFactorEnabled
              ? 'Logging in asks for a code from your authenticator app.'
              : 'Logging in asks only for your password.'
          }
          checked={twoFactorEnabled}
          switchTestId='two-factor-switch'
          // The switch shows the saved state; turning it on or off happens in the form or confirmation it opens.
          onCheckedChange={() => {
            const opener = twoFactorSwitch();
            if (twoFactorEnabled) {
              setOpening((count) => count + 1);
              setDisabling(true);
            } else if (opener) {
              form.open(
                {title: 'Turn on two-factor authentication', content: <TwoFactorSetupForm />},
                opener,
              );
            }
          }}
        />
      </div>
      <TwoFactorDisableDialog key={opening} open={disabling} onOpenChange={changeDisabling} />
    </>
  );
}
