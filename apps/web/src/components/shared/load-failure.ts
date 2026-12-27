import {tooManyRequestsMessage} from '@wisp/contracts';
import {CloudOff, WifiOff} from 'lucide-react';

import {DEVICE_OFFLINE} from '@/hooks/use-held-failure';
import {HttpError, NetworkError} from '@/utils/api';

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
      description: "The server can't be reached right now.",
    } as const;
  if (error instanceof HttpError)
    return {
      offline: false,
      icon: CloudOff,
      description:
        error.status >= 500
          ? 'The server had an error.'
          : (rateLimitDescription(error) ?? 'The server refused the request.'),
    } as const;
  return {
    offline: false,
    icon: CloudOff,
    description: 'Something went wrong while loading.',
    code: null,
  } as const;
}
