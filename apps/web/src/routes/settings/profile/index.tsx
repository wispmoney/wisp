import {createFileRoute} from '@tanstack/react-router';

import {Skeleton} from '@/components/ui/skeleton';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {EmailChangeDialog} from '@/features/settings/components/email-change/email-change-dialog';
import {NameChangeDialog} from '@/features/settings/components/name-change-dialog';
import {SettingsList, SettingsRowButton} from '@/features/settings/components/settings-group';
import {TimeZoneDialog} from '@/features/settings/components/time-zone-dialog';
import {formatTimeZone} from '@/features/settings/utils/time-zones';
import {useCurrentAccount} from '@/hooks/use-current-account';

export const Route = createFileRoute('/settings/profile/')({
  component: SettingsProfile,
});

function SettingsProfile() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});

  if (!currentAccount) {
    return <Skeleton className='h-64 w-full rounded-lg bg-card' />;
  }

  return (
    <SettingsList>
      <NameChangeDialog
        currentName={currentAccount.name}
        trigger={
          <SettingsRowButton
            label='Name'
            value={
              <span data-testid='current-account-name'>{currentAccount.name || 'Not set'}</span>
            }
            data-testid='edit-name-button'
          />
        }
      />
      <EmailChangeDialog
        currentEmail={currentAccount.email}
        trigger={
          <SettingsRowButton
            label='Email'
            value={<span data-testid='current-account-email'>{currentAccount.email}</span>}
            data-testid='change-email-button'
          />
        }
      />
      <TimeZoneDialog
        currentTimeZone={currentAccount.timeZone}
        trigger={
          <SettingsRowButton
            label='Time zone'
            value={
              <span data-testid='account-time-zone'>{formatTimeZone(currentAccount.timeZone)}</span>
            }
            data-testid='edit-time-zone-button'
          />
        }
      />
      <ReportingCurrencyRow />
    </SettingsList>
  );
}
