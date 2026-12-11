import {PropertyList} from '@/components/shared/property-list';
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
import {ChangeRow} from './change-row';
import {DataExportSettings} from './data-export/data-export-settings';
import {EmailChangeForm} from './email-change/email-change-form';
import {MerchantLogoStyleSwitcher} from './merchant-logo-style-switcher';
import {NameChangeForm} from './name-change-form';
import {SessionList} from './session/session-list';
import {SignInSettings} from './sign-in-settings';
import {TagSettings} from './tag-settings';
import {ThemeSwitcher} from './theme-switcher';
import {TimeZoneForm} from './time-zone-form';
import {useSettingsForm} from './use-settings-form';

function ProfileSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const form = useSettingsForm();

  if (!currentAccount) {
    return <Skeleton className='h-44 w-full rounded-lg' />;
  }

  return (
    <PropertyList>
      <ChangeRow
        id='setting-name'
        label='Name'
        data-testid='edit-name-button'
        onChange={(event) =>
          form.open(
            {title: 'Edit name', content: <NameChangeForm currentName={currentAccount.name} />},
            event.currentTarget,
          )
        }
      >
        <span data-testid='current-account-name'>{currentAccount.name || 'Not set'}</span>
      </ChangeRow>
      <ChangeRow
        id='setting-email'
        label='Email'
        data-testid='change-email-button'
        onChange={(event) =>
          form.open(
            {
              title: 'Change email',
              content: <EmailChangeForm currentEmail={currentAccount.email} />,
            },
            event.currentTarget,
          )
        }
      >
        <span data-testid='current-account-email'>{currentAccount.email}</span>
      </ChangeRow>
      <ChangeRow
        id='setting-time-zone'
        label='Time zone'
        data-testid='edit-time-zone-button'
        onChange={(event) =>
          form.open(
            {
              title: 'Time zone',
              content: <TimeZoneForm currentTimeZone={currentAccount.timeZone} />,
            },
            event.currentTarget,
          )
        }
      >
        <span data-testid='account-time-zone'>{formatTimeZone(currentAccount.timeZone)}</span>
      </ChangeRow>
      <ReportingCurrencyRow />
    </PropertyList>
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
    <PropertyList>
      <ThemeSwitcher />
      <MerchantLogoStyleSwitcher />
    </PropertyList>
  );
}

function CategoriesSettings() {
  return (
    <>
      <AiCategorizationSetting />
      <CategoryCounts />
    </>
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
