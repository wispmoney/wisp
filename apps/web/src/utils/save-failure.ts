import {tooManyRequestsLine} from '@wisp/contracts';

import {HttpError, NetworkError} from './api';

const UNREACHABLE = "Can't reach Wisp. Try again later.";
const UNCONFIRMED = "Couldn't confirm it. Check if it worked.";

export function saveFailureText(error: unknown, message: string) {
  if (error instanceof NetworkError) return error.sent ? UNCONFIRMED : UNREACHABLE;
  if (error instanceof HttpError && error.status === 429)
    return tooManyRequestsLine(error.retryAfterSeconds);
  return message;
}

export const saveFailureTexts = (message: string): [string, ...string[]] => [
  message,
  UNREACHABLE,
  UNCONFIRMED,
  ...[null, 59, 59 * 60].map(tooManyRequestsLine),
];
