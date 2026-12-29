import {format, parseISO} from 'date-fns';

import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {useCurrentAccount, useTwoFactorEnabled} from '@/hooks/use-current-account';

import {useOpenSettingsForm} from './use-settings-form';

export function SignInSettings() {
  const twoFactorEnabled = useTwoFactorEnabled();
  const passwordChangedAt = useCurrentAccount({skipFetch: true}).currentAccount?.passwordChangedAt;
  const openForm = useOpenSettingsForm();
  return (
    <PropertyGroup>
      <PropertyRow
        data-setting='password'
        label='Password'
        value={
          passwordChangedAt ? (
            `Last changed ${format(parseISO(passwordChangedAt), 'd MMM yyyy')}`
          ) : (
            <span aria-hidden>••••••••</span>
          )
        }
        onClick={({currentTarget}) => openForm({form: 'change-password'}, currentTarget)}
      />
      <PropertyRow
        data-setting='two-factor'
        label='Two-factor authentication'
        value={twoFactorEnabled ? 'On' : 'Off'}
        onClick={({currentTarget}) =>
          openForm({form: twoFactorEnabled ? 'two-factor-off' : 'two-factor'}, currentTarget)
        }
      />
    </PropertyGroup>
  );
}
