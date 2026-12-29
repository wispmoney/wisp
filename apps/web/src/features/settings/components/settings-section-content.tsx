import {useAddData} from '@/features/add-data/use-add-data';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';

import type {SettingsSectionKey} from '../sections';
import {ConnectedAppsSettings} from './access-tokens/connected-apps-settings';
import {AccountDelete} from './account-delete/account-delete';
import {AiCategorizationSetting} from './ai-categorization-setting';
import {DataExportSettings} from './data-export/data-export-settings';
import {LoginSettings} from './login-settings';
import {PreferencesSettings} from './preferences-settings';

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

const CONTENT: Record<SettingsSectionKey, () => React.ReactNode> = {
  preferences: PreferencesSettings,
  login: LoginSettings,
  notifications: NotificationSettings,
  categorization: AiCategorizationSetting,
  integrations: ConnectedAppsSettings,
  data: DataSettings,
};

export function SettingsSectionContent({section}: {section: SettingsSectionKey}) {
  const Content = CONTENT[section];
  return <Content />;
}
