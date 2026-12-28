import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  NotificationPreferencesUpdate,
  NotificationSettings,
  PushSubscriptionRegistration,
  PushSubscriptionRemoval,
} from '@wisp/contracts';

import {api} from '@/utils/api';
import {
  getDeviceSubscription,
  setDeviceTurnedOff,
  subscribeDevice,
  toRegistration,
  unsubscribeDevice,
} from '@/utils/push-device';
import {useWritesTo} from '@/utils/unconfirmed-write';

const SETTINGS_KEY = ['notifications'] as const;
export const DEVICE_KEY = ['notifications', 'device'] as const;
export const SUBSCRIPTIONS = '/notifications/subscriptions';

const notificationSettingsQueryOptions = queryOptions({
  queryKey: SETTINGS_KEY,
  queryFn: () => api.get<NotificationSettings>('/notifications', {quiet: true}),
});

const deviceSubscriptionQueryOptions = queryOptions({
  queryKey: DEVICE_KEY,
  queryFn: async () => (await getDeviceSubscription())?.endpoint ?? null,
  networkMode: 'always',
  gcTime: 0,
});

export function useNotificationSettings({enabled = true, background = false} = {}) {
  return useQuery({
    ...notificationSettingsQueryOptions,
    enabled,
    staleTime: background ? Infinity : undefined,
  });
}

export function useUpdateNotificationPreferences({savesChange = true} = {}) {
  const queryClient = useQueryClient();
  const writes = useWritesTo<NotificationSettings>([{queryKey: SETTINGS_KEY, exact: true}], {
    stores: (settings) => queryClient.setQueryData(SETTINGS_KEY, settings),
  });
  return useMutation({
    ...writes,
    meta: {savesChange},
    mutationFn: (update: NotificationPreferencesUpdate) =>
      api.patch<NotificationSettings>('/notifications/preferences', update, {failsInPlace: true}),
    onMutate: async (update) => {
      const stopped = await writes.onMutate();
      const previous = queryClient.getQueryData<NotificationSettings>(SETTINGS_KEY);
      if (previous) {
        queryClient.setQueryData<NotificationSettings>(SETTINGS_KEY, {
          ...previous,
          preferences: {...previous.preferences, ...update},
        });
      }
      return {...stopped, previous};
    },
    onError: (error, update, context) => {
      if (context?.previous) queryClient.setQueryData(SETTINGS_KEY, context.previous);
      writes.onError(error, update, context);
    },
  });
}

export function useDeviceSubscription() {
  return useQuery(deviceSubscriptionQueryOptions);
}

export function useAllowNotifications() {
  const queryClient = useQueryClient();
  const update = useUpdateNotificationPreferences({savesChange: false});
  return useMutation({
    meta: {savesChange: true},
    mutationFn: async ({publicKey}: {publicKey: string; bankAlertsOff: boolean}) => {
      const registration = await subscribeDevice(publicKey);
      await api.put(SUBSCRIPTIONS, registration, {failsInPlace: true});
      setDeviceTurnedOff(false);
      return registration.endpoint;
    },
    onSuccess: async (endpoint, {bankAlertsOff}) => {
      queryClient.setQueryData(DEVICE_KEY, endpoint);
      if (bankAlertsOff) await update.mutateAsync({bankConnections: true});
    },
  });
}

export function useTurnOffNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: {savesChange: true},
    mutationFn: async () => {
      setDeviceTurnedOff(true);
      const endpoint = await unsubscribeDevice();
      if (endpoint) {
        await api.delete(SUBSCRIPTIONS, {endpoint} satisfies PushSubscriptionRemoval, {
          failsInPlace: true,
        });
      }
    },
    onSettled: () => queryClient.invalidateQueries({queryKey: DEVICE_KEY}),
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
