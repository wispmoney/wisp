import type {PushSubscriptionRegistration} from '@wisp/contracts';

import {iosVersion, isStandalone} from '@/utils/installed-app';

/** iPhone and iPad deliver web push only to apps added to the Home Screen on iOS 16.4 or later. */
export type PushSupport =
  'supported' | 'ios-add-to-home-screen' | 'ios-update' | 'android-install' | 'unsupported';

export function getPushSupport(): PushSupport {
  const ios = iosVersion();
  if (ios !== null && ios < 1604) return 'ios-update';
  if (ios !== null && !isStandalone()) return 'ios-add-to-home-screen';
  if (/Android/.test(navigator.userAgent) && !isStandalone()) return 'android-install';
  const capable =
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  return capable ? 'supported' : 'unsupported';
}

/** Only installed desktop Chrome and Edge and iPhone Home Screen apps have the Badging API. */
export function setAppBadge(count: number) {
  if (!('setAppBadge' in navigator)) return;
  const request = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  void request.catch(() => {
    /* The badge is a hint; a refused badge changes nothing else. */
  });
}

async function getRegistration() {
  if (!('serviceWorker' in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
}

export async function getDeviceSubscription(): Promise<PushSubscription | null> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return null;
  const registration = await getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export class NotificationPermissionError extends Error {
  constructor(public permission: NotificationPermission) {
    super('Notifications are not allowed.');
  }
}

function toKey(base64url: string) {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
  return Uint8Array.from(bytes, (char) => char.charCodeAt(0));
}

/** Call it from a click: browsers only ask for permission in response to one. */
export async function subscribeDevice(publicKey: string): Promise<PushSubscriptionRegistration> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new NotificationPermissionError(permission);
  return subscribeAllowedDevice(publicKey);
}

/** iPhone and iPad may refuse to subscribe outside a click. */
export async function subscribeAllowedDevice(
  publicKey: string,
  isStopped = () => false,
): Promise<PushSubscriptionRegistration> {
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (existing) return toRegistration(existing);
  if (isStopped()) throw new Error('The subscription attempt was stopped.');
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toKey(publicKey),
  });
  return toRegistration(subscription);
}

export function toRegistration(subscription: PushSubscription): PushSubscriptionRegistration {
  const {endpoint, keys} = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth)
    throw new Error('The browser returned no push keys.');
  return {endpoint, keys: {p256dh: keys.p256dh, auth: keys.auth}};
}

export async function unsubscribeDevice(): Promise<string | null> {
  const registration = await getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  await subscription.unsubscribe();
  return subscription.endpoint;
}

const TURNED_OFF_KEY = 'wisp-device-alerts-off';
const UNREADABLE_CHOICE_STAYS_OFF = true;

export function isDeviceTurnedOff() {
  try {
    return localStorage.getItem(TURNED_OFF_KEY) === 'true';
  } catch {
    return UNREADABLE_CHOICE_STAYS_OFF;
  }
}

export function setDeviceTurnedOff(turnedOff: boolean) {
  try {
    if (turnedOff) localStorage.setItem(TURNED_OFF_KEY, 'true');
    else localStorage.removeItem(TURNED_OFF_KEY);
  } catch {
    /* Without storage the choice is not remembered; the subscription itself still ends or starts. */
  }
}
