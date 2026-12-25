import {tooManyRequestsMessage} from '@wisp/contracts';
import {format, isToday} from 'date-fns';
import {CloudOff, WifiOff} from 'lucide-react';
import {useState} from 'react';

import {DEVICE_OFFLINE} from '@/hooks/use-held-failure';
import {HttpError, NetworkError} from '@/utils/api';

const isDeviceOffline = (error: unknown) => !navigator.onLine || error === DEVICE_OFFLINE;

export const failedAtLabel = (time: number) =>
  format(time, isToday(time) ? 'HH:mm' : 'd MMM, HH:mm');

export function FailedAt() {
  const [failedAt] = useState(() => Date.now());
  return failedAtLabel(failedAt);
}

const failureKeys = new WeakMap<object, number>();
let lastFailureKey = 0;
export function failureKey(error: unknown) {
  if (typeof error !== 'object' || error === null) return String(error);
  let key = failureKeys.get(error);
  if (key === undefined) {
    key = ++lastFailureKey;
    failureKeys.set(error, key);
  }
  return key;
}

export function rateLimitDescription(error: unknown) {
  if (!(error instanceof HttpError) || error.status !== 429) return undefined;
  return tooManyRequestsMessage(error.retryAfterSeconds);
}

export function loadFailureText(what: string, error: unknown) {
  const reason = isDeviceOffline(error) ? "You're offline." : rateLimitDescription(error);
  return [`${what}.`, reason].filter(Boolean).join(' ');
}

export const shownFailure = (errors: unknown[]) =>
  errors.find((error) => rateLimitDescription(error) !== undefined) ?? errors[0];

export function describeFailure(error: unknown) {
  if (isDeviceOffline(error))
    return {
      offline: true,
      icon: WifiOff,
      description: 'This loads once the device is back online.',
      code: null,
    } as const;
  if (error instanceof NetworkError || error == null)
    return {
      offline: false,
      icon: CloudOff,
      description: "The server can't be reached right now.",
      code: 'No response',
    } as const;
  if (error instanceof HttpError)
    return {
      offline: false,
      icon: CloudOff,
      description:
        error.status >= 500
          ? 'The server had an error.'
          : (rateLimitDescription(error) ?? 'The server refused the request.'),
      code: String(error.status),
    } as const;
  return {
    offline: false,
    icon: CloudOff,
    description: 'Something went wrong while loading.',
    code: null,
  } as const;
}
