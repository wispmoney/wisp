import {format, isToday} from 'date-fns';
import {CloudOff, WifiOff} from 'lucide-react';
import {useState} from 'react';

import {HttpError, NetworkError} from '@/utils/api';
import {formatRetryAfter} from '@/utils/retry-after';

export const failedAtLabel = (time: number) =>
  format(time, isToday(time) ? 'HH:mm' : 'd MMM, HH:mm');

export function FailedAt() {
  const [failedAt] = useState(() => Date.now());
  return failedAtLabel(failedAt);
}

const failureKeys = new WeakMap<object, number>();
let lastFailureKey = 0;
/** One key per error object, so each new failure gets its own time. */
export function failureKey(error: unknown) {
  if (typeof error !== 'object' || error === null) return String(error);
  let key = failureKeys.get(error);
  if (key === undefined) {
    key = ++lastFailureKey;
    failureKeys.set(error, key);
  }
  return key;
}

/** What a load state says about a rate limit, with the server's wait when it sent one; undefined for other failures. */
export function rateLimitDescription(error: unknown) {
  if (!(error instanceof HttpError) || error.status !== 429) return undefined;
  return `Too many requests for now. ${error.retryAfterSeconds === undefined ? 'Try again in a moment.' : formatRetryAfter(error.retryAfterSeconds)}`;
}

/** Of several failed reads one state reports, the one to describe: a rate limit, which carries a wait, comes first. */
export const shownFailure = (errors: unknown[]) =>
  errors.find((error) => rateLimitDescription(error) !== undefined) ?? errors[0];

export function describeFailure(error: unknown) {
  if (!navigator.onLine)
    return {
      offline: true,
      icon: WifiOff,
      description: 'This loads once the device is back online.',
      code: null,
    } as const;
  // A request without a reply, or one paused until the server answers again.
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
