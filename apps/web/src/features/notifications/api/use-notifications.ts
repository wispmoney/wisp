import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  NotificationPreferencesUpdate,
  NotificationSettings,
  PushSubscriptionRegistration,
  PushSubscriptionRemoval,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {
  NotificationPermissionError,
  getDeviceSubscription,
  setDeviceTurnedOff,
  subscribeDevice,
  toRegistration,
  unsubscribeDevice,
} from '@/features/notifications/utils/push-device';
import {api, wasToasted} from '@/utils/api';

const SETTINGS_KEY = ['notifications'] as const;
export const DEVICE_KEY = ['notifications', 'device'] as const;
export const SUBSCRIPTIONS = '/notifications/subscriptions';

/**
 * The owner's alert choices and the key this browser subscribes with. A failed read shows no toast: Settings shows
 * its own error with Retry, and a background reader stays silent. A background reader passes `background` to read
 * them once per app open.
 */
export function useNotificationSettings({enabled = true, background = false} = {}) {
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api.get<NotificationSettings>('/notifications', {quiet: true}),
    enabled,
    staleTime: background ? Infinity : undefined,
  });
}

export function useUpdateNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: NotificationPreferencesUpdate) =>
      api.patch<NotificationSettings>('/notifications/preferences', update),
    onMutate: async (update) => {
      await queryClient.cancelQueries({queryKey: SETTINGS_KEY, exact: true});
      const previous = queryClient.getQueryData<NotificationSettings>(SETTINGS_KEY);
      if (previous) {
        queryClient.setQueryData<NotificationSettings>(SETTINGS_KEY, {
          ...previous,
          preferences: {...previous.preferences, ...update},
        });
      }
      return {previous};
    },
    onSuccess: (settings) => queryClient.setQueryData(SETTINGS_KEY, settings),
    onError: (error, _update, context) => {
      if (context?.previous) queryClient.setQueryData(SETTINGS_KEY, context.previous);
      if (!wasToasted(error))
        toast.error("Couldn't turn on notifications for this device. Try again.");
    },
  });
}

export function useDeviceSubscription() {
  return useQuery({
    queryKey: DEVICE_KEY,
    queryFn: async () => (await getDeviceSubscription())?.endpoint ?? null,
    // The browser holds the answer, so it needs no connection and nothing is saved for offline use.
    networkMode: 'always',
    gcTime: 0,
  });
}

/** Only call it from a click. */
export function useAllowNotifications() {
  const queryClient = useQueryClient();
  const update = useUpdateNotificationPreferences();
  return useMutation({
    mutationFn: async ({publicKey}: {publicKey: string; bankAlertsOff: boolean}) => {
      const registration = await subscribeDevice(publicKey);
      await api.put(SUBSCRIPTIONS, registration);
      setDeviceTurnedOff(false);
      return registration.endpoint;
    },
    // Here rather than in the switch, so the account's choice follows even when Settings closes meanwhile.
    onSuccess: async (endpoint, {bankAlertsOff}) => {
      queryClient.setQueryData(DEVICE_KEY, endpoint);
      // Its own failure says so in a toast.
      if (bankAlertsOff) await update.mutateAsync({bankConnections: true}).catch(() => null);
    },
    onError: (error) => {
      // A refused permission is shown on the settings screen itself.
      if (error instanceof NotificationPermissionError || wasToasted(error)) return;
      toast.error("Couldn't turn on notifications for this device. Try again.");
    },
  });
}

export function useTurnOffNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      setDeviceTurnedOff(true);
      const endpoint = await unsubscribeDevice();
      if (endpoint) {
        await api.delete(SUBSCRIPTIONS, {endpoint} satisfies PushSubscriptionRemoval);
      }
    },
    onSettled: () => queryClient.invalidateQueries({queryKey: DEVICE_KEY}),
    onError: (error) => {
      if (!wasToasted(error))
        toast.error("Couldn't turn off notifications for this device. Try again.");
    },
  });
}

/**
 * Registers this browser's existing subscription with the signed-in session, so a device that was signed in again
 * after its session ended keeps getting alerts. Logging out ends the subscription, so it then registers nothing.
 */
export async function registerExistingSubscription() {
  const subscription = await getDeviceSubscription();
  if (subscription)
    await api.put(
      SUBSCRIPTIONS,
      toRegistration(subscription) satisfies PushSubscriptionRegistration,
      {quiet: true},
    );
}
