import {FailedLoad} from '@/components/core/failed-load';
import {PropertyGroup} from '@/components/core/property-row';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useBankSync} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {useNotificationSettings} from '../api/use-notifications';
import {BankAlerts} from './bank-alerts';
import {ImportReminders} from './import-reminders';

export function NotificationSettings() {
  const bankSync = useBankSync();
  const imports = useBankImports();
  const importShown =
    !bankSync || imports.state === 'on' || (imports.state === 'unknown' && imports.isFetching);
  const read = useNotificationSettings({enabled: bankSync});
  const failure = useHeldFailure(read);

  return (
    <div className='flex flex-col gap-8'>
      {bankSync && (
        <PropertyGroup title='Notifications on this device'>
          <BankAlerts
            settings={read.data}
            failed={
              failure && (
                <FailedLoad
                  size='line'
                  title="Couldn't load notification settings"
                  failure={failure}
                />
              )
            }
          />
        </PropertyGroup>
      )}
      {importShown && <ImportReminders />}
    </div>
  );
}
