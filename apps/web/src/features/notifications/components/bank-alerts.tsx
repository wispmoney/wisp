import type {NotificationSettings} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {Row} from '@/components/core/row';
import {Switch} from '@/components/core/switch';
import {InstallButton} from '@/features/install/components/install-button';
import {offersInstall, useInstallWay} from '@/features/install/use-install';
import {installGuide} from '@/features/install/utils/install-guide';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {offlineReason} from '@/utils/offline-reason';
import {NotificationPermissionError, type PushSupport, getPushSupport} from '@/utils/push-device';

import {
  useAllowNotifications,
  useDeviceSubscription,
  useTurnOffNotifications,
} from '../api/use-notifications';

const UNSUPPORTED: Record<Exclude<PushSupport, 'supported'>, string> = {
  'needs-install': 'Open Wisp from your home screen to turn on notifications.',
  'ios-update': 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
  unsupported: "This browser can't show notifications.",
};

const LABEL = 'Bank connections';
const DETAIL = 'When a bank stops syncing or is about to';
const TURN_ON_FAILED = "Couldn't turn on notifications for this device. Try again.";
const TURN_OFF_FAILED = "Couldn't turn off notifications for this device. Try again.";
const FAILURES = [TURN_ON_FAILED, TURN_OFF_FAILED] as const;
const OFFLINE = offlineReason('save');

const DeviceNote = ({children}: {children: ReactNode}) => (
  <div className='py-3.5 font-text'>
    <p className='text-row text-ink'>{LABEL}</p>
    <p role='status' className='mt-0.75 text-detail text-pretty text-ink-quiet'>
      {children}
    </p>
  </div>
);

const FAILURE_ROOM = {text: undefined, room: FAILURES};

export const BankAlertsLoading = ({still}: {still?: boolean}) => (
  <Switch
    loading
    still={still}
    label={LABEL}
    detail={DETAIL}
    lineRoom={OFFLINE}
    failure={FAILURE_ROOM}
  />
);

function currentPermission(): NotificationPermission | null {
  return 'Notification' in window ? Notification.permission : null;
}

export function BankAlerts({settings}: {settings?: NotificationSettings}) {
  const [support] = useState(getPushSupport);
  const [permission, setPermission] = useState(currentPermission);
  const [asked, setAsked] = useState<boolean>();
  const online = useIsOnline();
  const installWay = useInstallWay();
  const device = useDeviceSubscription();
  const allow = useAllowNotifications();
  const turnOff = useTurnOffNotifications();
  const failure = useFailureInPlace(FAILURES);

  const publicKey = settings?.publicKey;
  if (settings && !publicKey)
    return <DeviceNote>Notifications aren&apos;t available yet.</DeviceNote>;
  if (support !== 'supported') {
    const noNotifications = support === 'needs-install' && installGuide()?.noNotifications;
    if (noNotifications) return <DeviceNote>{noNotifications}</DeviceNote>;
    const canInstall = support === 'needs-install' && offersInstall(installWay);
    if (!canInstall) return <DeviceNote>{UNSUPPORTED[support]}</DeviceNote>;
    return (
      <InstallButton
        way={installWay}
        trigger={
          <Row
            look='wrapped'
            title={
              <span className='text-action'>Add Wisp to your home screen to get notifications</span>
            }
            detail='Then open Wisp from there to turn them on.'
          />
        }
      />
    );
  }
  if (permission === 'denied')
    return (
      <DeviceNote>
        <span className='text-attention'>Notifications are blocked.</span> Allow them in your
        browser or device settings, then reopen this page.
      </DeviceNote>
    );
  if (!settings || !publicKey || device.isPending) return <BankAlertsLoading />;

  const {bankConnections} = settings.preferences;
  const change = async (on: boolean) => {
    const report = failure.attempt(on ? TURN_ON_FAILED : TURN_OFF_FAILED);
    setAsked(on);
    try {
      await (on
        ? allow.mutateAsync({publicKey, bankAlertsOff: !bankConnections})
        : turnOff.mutateAsync());
    } catch (error) {
      if (error instanceof NotificationPermissionError) setPermission(error.permission);
      else report(error);
    } finally {
      setAsked(undefined);
    }
  };
  const saving = asked !== undefined;
  return (
    <Switch
      label={LABEL}
      detail={DETAIL}
      checked={asked ?? (Boolean(device.data) && bankConnections)}
      saving={saving}
      whyOff={online || saving ? undefined : OFFLINE}
      lineRoom={OFFLINE}
      failure={failure.inPlace}
      onCheckedChange={(on) => void change(on)}
    />
  );
}
