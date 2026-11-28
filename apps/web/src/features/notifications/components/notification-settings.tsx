import {type ReactNode, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Skeleton} from '@/components/ui/skeleton';
import {
  SettingsGroup,
  SettingsList,
  SettingsRow,
  SettingsSwitchRow,
} from '@/features/settings/components/settings-group';

import {
  useAllowNotifications,
  useDeviceSubscription,
  useNotificationSettings,
  useTurnOffNotifications,
  useUpdateNotificationPreferences,
} from '../api/use-notifications';
import {NotificationPermissionError, type PushSupport, getPushSupport} from '../utils/push-device';

/** Why this device cannot get alerts, in the words of what to do about it. */
const UNSUPPORTED: Record<Exclude<PushSupport, 'supported'>, string> = {
  'ios-add-to-home-screen':
    'On iPhone and iPad, add Wisp to your Home Screen first: tap Share, then Add to Home Screen, and open Wisp from there.',
  'ios-update': 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
  'android-install':
    'On Android, install Wisp first: open the browser menu, choose Install app, and open Wisp from your home screen.',
  unsupported: 'This browser can’t show notifications from Wisp.',
};

function currentPermission(): NotificationPermission | null {
  return 'Notification' in window ? Notification.permission : null;
}

function ThisDevice({publicKey}: {publicKey: string | null}) {
  const [support] = useState(getPushSupport);
  const [permission, setPermission] = useState(currentPermission);
  const device = useDeviceSubscription();
  const allow = useAllowNotifications();
  const turnOff = useTurnOffNotifications();

  if (!publicKey) {
    return (
      <SettingsRow
        label='This device'
        value={<Status>This Wisp server isn’t set up to send notifications.</Status>}
      />
    );
  }
  if (support !== 'supported') {
    return <SettingsRow label='This device' value={<Status>{UNSUPPORTED[support]}</Status>} />;
  }
  if (permission === 'denied') {
    return (
      <SettingsRow
        label='This device'
        value={
          <Status>
            Notifications are blocked for Wisp. Allow them in this browser’s site settings, then
            come back here.
          </Status>
        }
      />
    );
  }
  if (device.isPending) return <Skeleton className='h-16 w-full rounded-none' />;

  const on = Boolean(device.data);
  const pending = allow.isPending || turnOff.isPending;
  return (
    <SettingsSwitchRow
      label='This device'
      value={<Status>{on ? 'On. Alerts you have turned on arrive here.' : 'Off.'}</Status>}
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
      data-testid='device-notifications-switch'
    />
  );
}

const Status = ({children}: {children: ReactNode}) => <span role='status'>{children}</span>;

export function NotificationSettings() {
  const {data: settings, isPending, isError, error, refetch} = useNotificationSettings();
  const update = useUpdateNotificationPreferences();

  if (isPending) return <Skeleton className='h-72 w-full rounded-lg bg-card' />;
  if (isError) {
    return (
      <LoadErrorState title="Couldn't load notification settings" error={error} onRetry={refetch} />
    );
  }

  const {publicKey, preferences} = settings;
  return (
    <SettingsGroup
      id='alerts-heading'
      title='Alerts'
      description='Wisp only interrupts you when something needs you and can’t wait until you next open it.'
    >
      <SettingsList>
        <ThisDevice publicKey={publicKey} />
        {/* The alert choice is the account's, so it shows even while this device is off; it means nothing on a
            server that sends no push. */}
        {publicKey && (
          <SettingsSwitchRow
            label='Bank alerts'
            value='When a bank needs re-authorizing or has stopped syncing'
            checked={preferences.bankConnections}
            onCheckedChange={(checked) => update.mutate({bankConnections: checked})}
            data-testid='bank-alerts-switch'
          />
        )}
      </SettingsList>
    </SettingsGroup>
  );
}
