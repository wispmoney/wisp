import {type ReactNode, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {Skeleton} from '@/components/ui/skeleton';
import {InstallButton} from '@/features/install/components/install-button';
import {useInstallWay} from '@/features/install/use-install';
import {
  SettingsGroup,
  SettingsList,
  SettingsRow,
  SettingsRowButton,
} from '@/features/settings/components/settings-group';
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
    return (
      <SettingsRow
        label='Notifications'
        value={<Status>This server isn&apos;t set up to send notifications.</Status>}
      />
    );
  }
  if (support !== 'supported') {
    // Installing first: a row that starts it where this device lets a page, the steps in words where it doesn't.
    const canInstall =
      NEEDS_INSTALL.includes(support) && (installWay === 'steps' || installWay === 'prompt');
    return canInstall ? (
      <InstallButton
        way={installWay}
        trigger={
          <SettingsRowButton
            label='Install Wisp to get notifications'
            value='They arrive on installed apps only.'
          />
        }
      />
    ) : (
      <SettingsRow label='Notifications' value={<Status>{UNSUPPORTED[support]}</Status>} />
    );
  }
  if (permission === 'denied') {
    return (
      <SettingsRow
        label='Notifications'
        value={
          <Status>
            Blocked in this browser. Allow them in its site settings, then come back here.
          </Status>
        }
      />
    );
  }
  if (device.isPending) return <Skeleton className='h-16 w-full rounded-none' />;

  const on = Boolean(device.data);
  const pending = allow.isPending || turnOff.isPending;
  return (
    <SwitchRow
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
      trigger={
        <SettingsRowButton
          label='Install Wisp'
          value="Opens from its own icon, without the browser's address bar."
        />
      }
    />
  );

  if (isPending) return <Skeleton className='h-72 w-full rounded-lg bg-card' />;
  if (isError) {
    // Installing needs no notification settings, so it stays offered while they cannot load.
    return (
      <div className='space-y-10'>
        <LoadErrorState
          title="Couldn't load notification settings"
          error={error}
          onRetry={refetch}
        />
        {(installWay === 'steps' || installWay === 'prompt') && (
          <SettingsGroup id='device-notifications-heading' title='This device'>
            <SettingsList>{install}</SettingsList>
          </SettingsGroup>
        )}
        <EmailSettings />
      </div>
    );
  }

  const {publicKey, preferences} = settings;
  return (
    <div className='space-y-10'>
      <SettingsGroup id='device-notifications-heading' title='This device'>
        <SettingsList>
          <ThisDevice publicKey={publicKey} />
          {/* Wherever the row above doesn't already offer installing for notifications, installing stays a choice of
              its own: notifications work without it, this server sends none, or this device can't get them. */}
          {(!publicKey || !NEEDS_INSTALL.includes(getPushSupport())) && install}
        </SettingsList>
      </SettingsGroup>
      {/* The choice is the account's, so it shows even while this device is off; it means nothing on a server that
          sends no push. */}
      {/* Bank connections is the only topic, and an account without bank sync has no bank to be told about. */}
      {publicKey && bankSync && (
        <SettingsGroup
          id='notification-topics-heading'
          title='Notify me about'
          description="Only what needs you and can't wait, on every device you turned on."
        >
          <SettingsList>
            <SwitchRow
              label='Bank connections'
              // The switch moves at once; the line says the choice is still on its way until it is saved.
              status={
                update.isPending ? 'Saving…' : 'When a bank needs reconnecting or stops syncing'
              }
              checked={preferences.bankConnections}
              disabled={update.isPending}
              onCheckedChange={(checked) => update.mutate({bankConnections: checked})}
              switchTestId='bank-alerts-switch'
            />
          </SettingsList>
        </SettingsGroup>
      )}
      <EmailSettings />
    </div>
  );
}
