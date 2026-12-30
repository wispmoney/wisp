import type {NotificationSettings} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {Row} from '@/components/core/row';
import {Switch} from '@/components/core/switch';
import {InstallButton} from '@/features/install/components/install-button';
import {offersInstall, useInstallWay} from '@/features/install/use-install';
import {installGuide} from '@/features/install/utils/install-guide';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {knowledgeOf} from '@/utils/knowledge';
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

const BankAlertsLoading = ({still}: {still?: boolean}) => (
  <Switch
    loading
    still={still}
    label={LABEL}
    detail={DETAIL}
    lineRoom={OFFLINE}
    failure={FAILURE_ROOM}
  />
);

const SettingsFailed = ({failure}: {failure: Failure}) => (
  <FailedLoad size='line' title="Couldn't load notification settings" failure={failure} />
);

function currentPermission(): NotificationPermission | null {
  return 'Notification' in window ? Notification.permission : null;
}

const INSTALL_ROW = (
  <Row
    look='wrapped'
    action
    title='Add Wisp to your home screen to get notifications'
    detail='Then open Wisp from there to turn them on.'
  />
);

function browserNote(support: PushSupport, permission: NotificationPermission | null) {
  const guide = support === 'needs-install' ? installGuide() : undefined;
  if (guide?.noNotifications) return <DeviceNote>{guide.noNotifications}</DeviceNote>;
  if (support !== 'supported') return <DeviceNote>{UNSUPPORTED[support]}</DeviceNote>;
  if (permission !== 'denied') return null;
  return (
    <DeviceNote>
      <span className='text-attention'>Notifications are blocked.</span> Allow them in your browser
      or device settings, then reopen this page.
    </DeviceNote>
  );
}

export function BankAlerts({
  settings,
  failure,
}: {
  settings: NotificationSettings | undefined;
  failure: Failure | undefined;
}) {
  const [support] = useState(getPushSupport);
  const [permission, setPermission] = useState(currentPermission);
  const installWay = useInstallWay();
  const asksToInstall =
    support === 'needs-install' && offersInstall(installWay) && !installGuide()?.noNotifications;
  const note = asksToInstall ? INSTALL_ROW : browserNote(support, permission);
  return (
    <HoldRoom room={[<BankAlertsLoading key='usual' still />, note]}>
      {failure ? (
        <SettingsFailed failure={failure} />
      ) : (
        <DeviceAlerts
          settings={settings}
          note={asksToInstall ? <InstallButton way={installWay} trigger={INSTALL_ROW} /> : note}
          onRefused={setPermission}
        />
      )}
    </HoldRoom>
  );
}

function DeviceAlerts({
  settings,
  note,
  onRefused,
}: {
  settings: NotificationSettings | undefined;
  note: ReactNode;
  onRefused: (permission: NotificationPermission) => void;
}) {
  const [asked, setAsked] = useState<boolean>();
  const online = useIsOnline();
  const device = useDeviceSubscription();
  const deviceFailure = useHeldFailure(device);
  const allow = useAllowNotifications();
  const turnOff = useTurnOffNotifications();
  const failure = useFailureInPlace(FAILURES);

  if (!settings) return <BankAlertsLoading />;
  const {publicKey} = settings;
  if (!publicKey) return <DeviceNote>Notifications aren&apos;t available yet.</DeviceNote>;
  if (note) return note;
  if (deviceFailure) return <SettingsFailed failure={deviceFailure} />;
  if (knowledgeOf(device) !== 'known') return <BankAlertsLoading />;

  const {bankConnections} = settings.preferences;
  const change = async (on: boolean) => {
    const report = failure.attempt(on ? TURN_ON_FAILED : TURN_OFF_FAILED);
    setAsked(on);
    try {
      await (on
        ? allow.mutateAsync({publicKey, bankAlertsOff: !bankConnections})
        : turnOff.mutateAsync());
    } catch (error) {
      if (error instanceof NotificationPermissionError) onRefused(error.permission);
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
