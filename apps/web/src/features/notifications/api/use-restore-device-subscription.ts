import {useQueryClient} from '@tanstack/react-query';
import type {PushSubscriptionRegistration} from '@wisp/contracts';
import {useEffect} from 'react';

import {
  getDeviceSubscription,
  getPushSupport,
  isDeviceTurnedOff,
  subscribeAllowedDevice,
  unsubscribeDevice,
} from '@/features/notifications/utils/push-device';
import {api, getSessionSignal} from '@/utils/api';

import {
  DEVICE_KEY,
  SUBSCRIPTIONS,
  useDeviceSubscription,
  useNotificationSettings,
} from './use-notifications';

// docs/pwa.md, "Push alerts and the app badge": when a lost subscription is restored.
/** Clearing site data on Android removes the push subscription and keeps the permission. */
export function useRestoreDeviceSubscription(confirmed: boolean) {
  const queryClient = useQueryClient();
  const device = useDeviceSubscription();
  const restorable =
    device.data === null &&
    getPushSupport() === 'supported' &&
    Notification.permission === 'granted' &&
    !isDeviceTurnedOff();
  const {data: settings} = useNotificationSettings({
    enabled: confirmed && restorable,
    background: true,
  });
  const publicKey = confirmed && settings?.preferences.bankConnections ? settings.publicKey : null;

  useEffect(() => {
    if (!publicKey) return;
    let stopped = false;
    const sessionEnded = getSessionSignal();
    const isStopped = () => stopped || sessionEnded.aborted;
    void (async () => {
      if (getPushSupport() !== 'supported' || Notification.permission !== 'granted') return;
      if (isDeviceTurnedOff() || (await getDeviceSubscription())) return;
      await navigator.serviceWorker.ready;
      if (isStopped()) return;
      const registration = await subscribeAllowedDevice(publicKey, isStopped);
      if (!isStopped()) {
        queryClient.setQueryData(DEVICE_KEY, registration.endpoint);
        const registered = await api
          .put(SUBSCRIPTIONS, registration satisfies PushSubscriptionRegistration, {quiet: true})
          .then(
            () => true,
            () => false,
          );
        if (registered) return;
      }
      await unsubscribeDevice();
      await queryClient.invalidateQueries({queryKey: DEVICE_KEY});
    })().catch(() => {
      /* The browser refused, as iPhone and iPad may outside a click: Allow notifications still works. */
    });
    return () => {
      stopped = true;
    };
  }, [publicKey, queryClient]);
}
