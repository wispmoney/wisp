import {useId} from 'react';

import {GROUP_LINE, GROUP_TITLE, PropertyList} from '@/components/shared/property-list';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {InstallSetting} from '@/features/install/components/install-setting';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

import type {SettingsSectionKey} from '../sections';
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
  return (
    <>
      <PinnedSettings>
        <DataExportSettings />
      </PinnedSettings>
      <ImportsSettings />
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

/**
 * The AI switch and the list's heading stay under the dialog's header while the categories scroll, and each group's
 * label pins under them (`--pinned-top`) while its group is on screen; a window too short to spare the room pins nothing.
 */
function CategoriesSettings() {
  const headingId = useId();
  return (
    <>
      <PinnedSettings>
        <AiCategorizationSetting />
        <div className={cn(GROUP_LINE, 'mt-8')}>
          <h3 id={headingId} className={GROUP_TITLE}>
            Transactions per category
          </h3>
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
