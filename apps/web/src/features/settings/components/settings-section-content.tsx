import {useId} from 'react';

import {GroupHeading, PropertyList} from '@/components/shared/property-list';
import {useAddData} from '@/features/add-data/use-add-data';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {InstallSetting} from '@/features/install/components/install-setting';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {useCurrentAccount} from '@/hooks/use-current-account';
import type {SettingsSectionKey} from '@/hooks/use-settings-view';

import {IntegrationsSettings} from './access-tokens/integrations-settings';
import {AccountDelete} from './account-delete/account-delete';
import {AiCategorizationSetting} from './ai-categorization-setting';
import {CategoryCounts} from './category-counts';
import {ChangeRow} from './change-row';
import {DataExportSettings} from './data-export/data-export-settings';
import {EmailChangeForm} from './email-change/email-change-form';
import {MerchantLogoStyleSwitcher} from './merchant-logo-style-switcher';
import {NameChangeForm} from './name-change-form';
import {PinnedSettings} from './pinned-settings';
import {SessionList} from './session/session-list';
import {SignInSettings} from './sign-in-settings';
import {TagSettings} from './tag-settings';
import {ThemeSwitcher} from './theme-switcher';
import {TimeZoneRow} from './time-zone-row';
import {useSettingsForm} from './use-settings-form';

function ProfileSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const form = useSettingsForm();

  if (!currentAccount) return null;

  return (
    <PropertyList>
      <ChangeRow
        label='Name'
        data-testid='edit-name-button'
        onChange={(event) =>
          form.open({title: 'Change name', content: <NameChangeForm />}, event.currentTarget)
        }
      >
        <span data-testid='current-account-name'>{currentAccount.name || 'Not set'}</span>
      </ChangeRow>
      <ChangeRow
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
      <TimeZoneRow timeZone={currentAccount.timeZone} />
      <ReportingCurrencyRow />
    </PropertyList>
  );
}

function SecuritySettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});

  if (!currentAccount) return null;

  return (
    <>
      <PinnedSettings>
        <SignInSettings />
      </PinnedSettings>
      <SessionList />
    </>
  );
}

function DataSettings() {
  const addData = useAddData();
  return (
    <>
      <PinnedSettings>
        <DataExportSettings />
      </PinnedSettings>
      <ImportsSettings
        onImport={(event) => addData.openImport(event)}
        onOpen={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
      <PinnedSettings place='bottom'>
        <AccountDelete />
      </PinnedSettings>
    </>
  );
}

function AppearanceSettings() {
  return (
    <PropertyList>
      <ThemeSwitcher />
      <MerchantLogoStyleSwitcher />
      <InstallSetting />
    </PropertyList>
  );
}

function CategoriesSettings() {
  const headingId = useId();
  return (
    <>
      <PinnedSettings>
        <AiCategorizationSetting />
        <div className='mt-8'>
          <GroupHeading id={headingId} title='Transactions per category' />
        </div>
      </PinnedSettings>
      <CategoryCounts headingId={headingId} />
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
