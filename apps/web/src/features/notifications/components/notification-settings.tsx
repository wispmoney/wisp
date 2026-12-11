import {ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {PropertyGroup, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {Skeleton} from '@/components/ui/skeleton';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallWay} from '@/features/install/use-install';
import {useBankSync} from '@/hooks/use-current-account';

import {
  useAllowNotifications,
  useDeviceSubscription,
  useNotificationSettings,
  useTurnOffNotifications,
  useUpdateNotificationPreferences,
} from '../api/use-notifications';
import {NotificationPermissionError, type PushSupport, getPushSupport} from '../utils/push-device';
import {EmailSettings} from './email-settings';

const UNSUPPORTED: Record<Exclude<PushSupport, 'supported'>, string> = {
  'ios-add-to-home-screen':
    'On iPhone and iPad, add Wisp to your Home Screen first: tap Share, then Add to Home Screen, and open Wisp from there.',
  'ios-update': 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
  'android-install':
    'On Android, install Wisp first: open the browser menu, choose Install app, and open Wisp from your home screen.',
  unsupported: "This browser can't show notifications.",
};

const NEEDS_INSTALL: PushSupport[] = ['ios-add-to-home-screen', 'android-install'];

const installRow = (label: string, detail: string) => (
  <button
    type='button'
    className='flex min-h-14 w-full touch-manipulation items-center gap-3 border-b border-border/60 py-2 text-left transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
  >
    <span className='min-w-0 flex-1'>
      <span className='block text-body'>{label}</span>
      <span className='block text-body-small text-muted-foreground'>{detail}</span>
    </span>
    <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
  </button>
);

const deviceNote = (children: ReactNode) => (
  <PropertyList>
    <PropertyRow label='Notifications'>
      <Status>{children}</Status>
    </PropertyRow>
  </PropertyList>
);

function currentPermission(): NotificationPermission | null {
  return 'Notification' in window ? Notification.permission : null;
}

function ThisDevice({publicKey}: {publicKey: string | null}) {
  const [support] = useState(getPushSupport);
  const [permission, setPermission] = useState(currentPermission);
  const installWay = useInstallWay();
  const device = useDeviceSubscription();
  const allow = useAllowNotifications();
  const turnOff = useTurnOffNotifications();

  if (!publicKey) {
    return deviceNote("This server isn't set up to send notifications.");
  }
  if (support !== 'supported') {
    // Installing first: a row that starts it where this device lets a page, the steps in words where it doesn't.
    const canInstall =
      NEEDS_INSTALL.includes(support) && (installWay === 'steps' || installWay === 'prompt');
    return canInstall ? (
      <InstallButton
        way={installWay}
        trigger={installRow(
          'Install Wisp to get notifications',
          'They arrive on installed apps only.',
        )}
      />
    ) : (
      deviceNote(UNSUPPORTED[support])
    );
  }
  if (permission === 'denied') {
    return deviceNote(
      'Blocked in this browser. Allow them in its site settings, then come back here.',
    );
  }
  if (device.isPending) return <Skeleton className='my-1.5 h-11 w-full' />;

  const on = Boolean(device.data);
  const pending = allow.isPending || turnOff.isPending;
  return (
    <SwitchRow
      flush
      label='Notifications'
      status={<Status>{on ? 'On for this device' : 'Off for this device'}</Status>}
      checked={on}
      disabled={pending}
      onCheckedChange={(checked) => {
        if (!checked) return turnOff.mutate();
        allow.mutate(publicKey, {
          onSettled: (_endpoint, error) => {
            setPermission(
              error instanceof NotificationPermissionError ? error.permission : currentPermission(),
            );
          },
        });
      }}
      data-testid='device-notifications-row'
      switchTestId='device-notifications-switch'
    />
  );
}

const Status = ({children}: {children: ReactNode}) => <span role='status'>{children}</span>;

export function NotificationSettings() {
  const {data: settings, isPending, isError, error, refetch} = useNotificationSettings();
  const update = useUpdateNotificationPreferences();
  const installWay = useInstallWay();
  const bankSync = useBankSync();

  const install = (
    <InstallButton
      way={installWay}
      trigger={installRow(
        'Install Wisp',
        "Opens from its own icon, without the browser's address bar.",
      )}
    />
  );

  if (isPending) return <Skeleton className='h-72 w-full rounded-lg' />;
  if (isError) {
    // Installing needs no notification settings, so it stays offered while they cannot load.
    return (
      <>
        <LoadErrorState
          title="Couldn't load notification settings"
          error={error}
          onRetry={refetch}
        />
        {(installWay === 'steps' || installWay === 'prompt') && (
          <PropertyGroup id='setting-this-device' title='This device'>
            {install}
          </PropertyGroup>
        )}
        <EmailSettings />
      </>
    );
  }

  const {publicKey, preferences} = settings;
  return (
    <>
      <PropertyGroup id='setting-this-device' title='This device'>
        <ThisDevice publicKey={publicKey} />
        {/* Wherever the row above doesn't already offer installing for notifications, installing stays a choice of
            its own: notifications work without it, this server sends none, or this device can't get them. */}
        {(!publicKey || !NEEDS_INSTALL.includes(getPushSupport())) && install}
      </PropertyGroup>
      {/* The choice is the account's, so it shows even while this device is off; it means nothing on a server that
          sends no push. */}
      {/* Bank connections is the only topic, and an account without bank sync has no bank to be told about. */}
      {publicKey && bankSync && (
        <PropertyGroup
          id='setting-notify-me-about'
          title='Notify me about'
          description='Only what needs you, on every device you turned on. Alerts arrive between 09:00 and 21:00 your time, so ones found overnight wait until morning.'
        >
          <SwitchRow
            id='setting-bank-connections'
            flush
            label='Bank connections'
            // The switch moves at once; the line says the choice is still on its way until it is saved.
            status={
              update.isPending ? 'Saving…' : 'When a bank needs reconnecting or stops syncing'
            }
            checked={preferences.bankConnections}
            disabled={update.isPending}
            onCheckedChange={(checked) => update.mutate({bankConnections: checked})}
            data-testid='bank-alerts-row'
            switchTestId='bank-alerts-switch'
          />
        </PropertyGroup>
      )}
      <EmailSettings />
    </>
  );
}
