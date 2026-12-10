import {createFileRoute} from '@tanstack/react-router';

import {ImportsSettings} from '@/features/file-import/components/imports-settings';
import {AccountDelete} from '@/features/settings/components/account-delete/account-delete';
import {DataExportSettings} from '@/features/settings/components/data-export/data-export-settings';

export const Route = createFileRoute('/settings/data/')({
  component: SettingsData,
});

function SettingsData() {
  return (
    <div className='space-y-10'>
      <ImportsSettings />
      <DataExportSettings />
      <AccountDelete />
    </div>
  );
}
