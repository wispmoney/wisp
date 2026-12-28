import {useAddData} from '@/features/add-data/use-add-data';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {InstallSetting} from '@/features/install/components/install-setting';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';
import {useCurrentAccount} from '@/hooks/use-current-account';

import type {SettingsSectionKey} from '../sections';
import {ConnectedAppsSettings} from './access-tokens/connected-apps-settings';
import {AccountDelete} from './account-delete/account-delete';
import {AiCategorizationSetting} from './ai-categorization-setting';
import {DataExportSettings} from './data-export/data-export-settings';
import {HideAmountsSetting} from './hide-amounts-setting';
import {ProfileSettings} from './profile-settings';
import {SessionList} from './session/session-list';
import {SignInSettings} from './sign-in-settings';
import {ThemeSwitcher} from './theme-switcher';
import {VibrationSetting} from './vibration-setting';

function SecuritySettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});

  if (!currentAccount) return null;

  return (
    <div className='flex flex-col gap-8'>
      <SignInSettings />
      <SessionList />
    </div>
  );
}

function DataSettings() {
  const addData = useAddData();
  return (
    <div className='flex flex-col gap-8'>
      <DataExportSettings />
      <ImportsSettings
        onImport={(event) => addData.openImport(event)}
        onOpen={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
      <div className='border-t border-rule pt-3'>
        <AccountDelete />
      </div>
    </div>
  );
}

function AppearanceSettings() {
  return (
    <div className='flex flex-col gap-4 font-text'>
      <ThemeSwitcher />
      <HideAmountsSetting />
      <VibrationSetting />
      <InstallSetting />
    </div>
  );
}

const CONTENT: Record<SettingsSectionKey, () => React.ReactNode> = {
  profile: ProfileSettings,
  security: SecuritySettings,
  data: DataSettings,
  appearance: AppearanceSettings,
  notifications: NotificationSettings,
  categorization: AiCategorizationSetting,
  integrations: ConnectedAppsSettings,
};

export function SettingsSectionContent({section}: {section: SettingsSectionKey}) {
  const Content = CONTENT[section];
  return <Content />;
}
