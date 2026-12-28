import type {NotificationSettings as Settings} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallWay} from '@/features/install/use-install';
import {installGuide} from '@/features/install/utils/install-guide';
import {useBankSync} from '@/hooks/use-current-account';
import {NotificationPermissionError, type PushSupport, getPushSupport} from '@/utils/push-device';

import {
  useAllowNotifications,
  useDeviceSubscription,
  useNotificationSettings,
  useTurnOffNotifications,
} from '../api/use-notifications';
import {ImportReminders} from './import-reminders';

const UNSUPPORTED: Record<Exclude<PushSupport, 'supported'>, string> = {
  'needs-install': 'Open Wisp from your home screen to turn on notifications.',
  'ios-update': 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
  unsupported: "This browser can't show notifications.",
};

const NO_NOTIFICATIONS_HERE =
  'Notifications need Wisp installed with Chrome. Open Wisp in Chrome, log in there and install it.';

const LABEL = 'Bank connections';
const STATUS = 'When a bank stops syncing or is about to';

const deviceNote = (children: ReactNode) => (
  <div className='border-b border-border/60 py-1.5 first:pt-3'>
    <p className='text-body font-medium'>{LABEL}</p>
    <p role='status' className='mt-0.5 pb-1 text-body-small text-muted-foreground'>
      {children}
    </p>
  </div>
);

function currentPermission(): NotificationPermission | null {
  return 'Notification' in window ? Notification.permission : null;
}

function BankAlerts({settings}: {settings?: Settings}) {
  const [support] = useState(getPushSupport);
  const [permission, setPermission] = useState(currentPermission);
  const installWay = useInstallWay();
  const device = useDeviceSubscription();
  const allow = useAllowNotifications();
  const turnOff = useTurnOffNotifications();

  const publicKey = settings?.publicKey;
  if (settings && !publicKey) return deviceNote("This server isn't set up to send notifications.");
  if (support !== 'supported') {
    const canInstall =
      support === 'needs-install' && (installWay === 'steps' || installWay === 'prompt');
    if (canInstall && installGuide()?.noNotifications) return deviceNote(NO_NOTIFICATIONS_HERE);
    return canInstall ? (
      <InstallButton
        way={installWay}
        trigger={
          <button
            type='button'
            className='flex min-h-14 w-full touch-manipulation items-center gap-3 border-b border-border/60 py-2 text-left transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
          >
            <span className='min-w-0 flex-1'>
              <span className='block text-body text-primary'>
                Install Wisp to get notifications
              </span>
              <span className='block text-body-small text-muted-foreground'>
                Notifications work only in the installed app.
              </span>
            </span>
            <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
          </button>
        }
      />
    ) : (
      deviceNote(UNSUPPORTED[support])
    );
  }
  if (permission === 'denied')
    return deviceNote(
      <>
        <span className='text-warning'>Notifications are blocked.</span> Allow them in your browser
        or device settings, then reopen this page.
      </>,
    );
  if (!settings || !publicKey || device.isPending)
    return <SwitchRow flush loading label={LABEL} status={STATUS} />;
  const {preferences} = settings;

  return (
    <SwitchRow
      flush
      label={LABEL}
      status={STATUS}
      checked={Boolean(device.data) && preferences.bankConnections}
      disabled={allow.isPending || turnOff.isPending}
      onCheckedChange={(checked) => {
        if (!checked) return turnOff.mutate();
        allow.mutate(
          {publicKey, bankAlertsOff: !preferences.bankConnections},
          {
            onSettled: (_endpoint, error) => {
              setPermission(
                error instanceof NotificationPermissionError
                  ? error.permission
                  : currentPermission(),
              );
            },
          },
        );
      }}
      data-testid='device-notifications-row'
      switchTestId='device-notifications-switch'
    />
  );
}

export function NotificationSettings() {
  const bankSync = useBankSync();
  const imports = useBankImports();
  const importShown =
    !bankSync || imports.state === 'on' || (imports.state === 'unknown' && imports.isFetching);
  const {data: settings, isError, error, refetch} = useNotificationSettings({enabled: bankSync});

  return (
    <>
      {bankSync &&
        (isError ? (
          <LoadErrorState
            size='section'
            title="Couldn't load notification settings"
            error={error}
            onRetry={refetch}
          />
        ) : (
          <PropertyGroup title='Notifications on this device'>
            <BankAlerts settings={settings} />
          </PropertyGroup>
        ))}
      {importShown && <ImportReminders />}
    </>
  );
}
