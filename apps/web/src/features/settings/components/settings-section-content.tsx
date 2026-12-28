import {useId} from 'react';

import {GroupHeading} from '@/components/shared/property-list';
import {StickyHeading} from '@/components/shared/scrolling-group';
import {useAddData} from '@/features/add-data/use-add-data';
import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {InstallSetting} from '@/features/install/components/install-setting';
import {NotificationSettings} from '@/features/notifications/components/notification-settings';
import {useCurrentAccount} from '@/hooks/use-current-account';

import type {SettingsSectionKey} from '../sections';
import {IntegrationsSettings} from './access-tokens/integrations-settings';
import {AccountDelete} from './account-delete/account-delete';
import {AiCategorizationSetting} from './ai-categorization-setting';
import {CategoryCounts} from './category-counts';
import {DataExportSettings} from './data-export/data-export-settings';
import {ProfileSettings} from './profile-settings';
import {SessionList} from './session/session-list';
import {SignInSettings} from './sign-in-settings';
import {TagSettings} from './tag-settings';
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
      <VibrationSetting />
      <InstallSetting />
    </div>
  );
}

function CategoriesSettings() {
  const headingId = useId();
  return (
    <>
      <AiCategorizationSetting />
      <div className='mt-8'>
        <StickyHeading>
          <GroupHeading id={headingId} title='Transactions per category' />
        </StickyHeading>
        <CategoryCounts headingId={headingId} />
      </div>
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
