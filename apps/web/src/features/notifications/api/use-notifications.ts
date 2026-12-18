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
    onSuccess: async (endpoint, {bankAlertsOff}) => {
      queryClient.setQueryData(DEVICE_KEY, endpoint);
      if (bankAlertsOff) await update.mutateAsync({bankConnections: true}).catch(() => null);
    },
    onError: (error) => {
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

export async function registerExistingSubscription() {
  const subscription = await getDeviceSubscription();
  if (subscription)
    await api.put(
      SUBSCRIPTIONS,
      toRegistration(subscription) satisfies PushSubscriptionRegistration,
      {quiet: true},
    );
}
