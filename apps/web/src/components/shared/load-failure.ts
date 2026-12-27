import {tooManyRequestsMessage} from '@wisp/contracts';
import {CloudOff, WifiOff} from 'lucide-react';

import {DEVICE_OFFLINE} from '@/hooks/use-held-failure';
import {HttpError, NetworkError} from '@/utils/api';

const FAILED_WHILE_LOADING = 'Something went wrong while loading.';

const isDeviceOffline = (error: unknown) => !navigator.onLine || error === DEVICE_OFFLINE;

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
    } as const;
  if (error instanceof NetworkError || error == null)
    return {
      offline: false,
      icon: CloudOff,
      description: "Can't reach Wisp right now.",
    } as const;
  if (error instanceof HttpError)
    return {
      offline: false,
      icon: CloudOff,
      description:
        error.status >= 500
          ? 'Something went wrong on our side.'
          : (rateLimitDescription(error) ?? FAILED_WHILE_LOADING),
    } as const;
  return {
    offline: false,
    icon: CloudOff,
    description: FAILED_WHILE_LOADING,
    code: null,
  } as const;
}
