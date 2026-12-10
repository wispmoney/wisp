import {Skeleton} from '@/components/ui/skeleton';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {useCurrentAccount} from '@/hooks/use-current-account';

import type {SettingsSectionKey} from '../sections';
import {formatTimeZone} from '../utils/time-zones';
import {IntegrationsSettings} from './access-tokens/integrations-settings';
import {AccountDelete} from './account-delete/account-delete';
import {AiCategorizationSetting} from './ai-categorization-setting';
import {CategoryCounts} from './category-counts';
import {DataExportSettings} from './data-export/data-export-settings';
import {EmailChangeDialog} from './email-change/email-change-dialog';
import {MerchantLogoStyleSwitcher} from './merchant-logo-style-switcher';
import {NameChangeForm} from './name-change-form';
import {SessionList} from './session/session-list';
import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';
import {SignInSettings} from './sign-in-settings';
import {TagSettings} from './tag-settings';
import {ThemeSwitcher} from './theme-switcher';
import {TimeZoneDialog} from './time-zone-dialog';
import {useSettingsForm} from './use-settings-form';

function ProfileSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const form = useSettingsForm();

  if (!currentAccount) {
    return <Skeleton className='h-64 w-full rounded-lg bg-card' />;
  }

  return (
    <SettingsList>
      <SettingsRowButton
        id='setting-name'
        label='Name'
        value={<span data-testid='current-account-name'>{currentAccount.name || 'Not set'}</span>}
        data-testid='edit-name-button'
        onClick={(event) =>
          form.open(
            {title: 'Edit name', content: <NameChangeForm currentName={currentAccount.name} />},
            event.currentTarget,
          )
        }
      />
      <EmailChangeDialog
        currentEmail={currentAccount.email}
        trigger={
          <SettingsRowButton
            id='setting-email'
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
            id='setting-time-zone'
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

function SecuritySettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});

  if (!currentAccount) {
    return <Skeleton className='h-112 w-full rounded-lg bg-card' />;
  }

  return (
    <div className='space-y-10'>
      <SignInSettings />
      <SessionList />
    </div>
  );
}

function DataSettings() {
  return (
    <div className='space-y-10'>
      <ImportsSettings />
      <DataExportSettings />
      <AccountDelete />
    </div>
  );
}

function AppearanceSettings() {
  return (
    <div className='space-y-10'>
      <SettingsGroup
        id='theme-heading'
        title='Theme'
        description="System follows your device's light or dark setting."
      >
        <ThemeSwitcher />
      </SettingsGroup>
      <SettingsGroup
        id='merchant-logos-heading'
        title='Merchant logos'
        description='How logos look beside your transactions.'
      >
        <MerchantLogoStyleSwitcher />
      </SettingsGroup>
    </div>
  );
}

function CategoriesSettings() {
  return (
    <div className='space-y-10'>
      <AiCategorizationSetting />
      <CategoryCounts />
    </div>
  );
}

const CONTENT: Record<SettingsSectionKey, () => React.ReactNode> = {
  profile: ProfileSettings,
  security: SecuritySettings,
  data: DataSettings,
  appearance: AppearanceSettings,
  notifications: NotificationSettings,
  categories: CategoriesSettings,
  tags: TagSettings,
  integrations: IntegrationsSettings,
};

export function SettingsSectionContent({section}: {section: SettingsSectionKey}) {
  const Content = CONTENT[section];
  return <Content />;
}
