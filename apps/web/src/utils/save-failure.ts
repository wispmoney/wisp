import {tooManyRequestsLine} from '@wisp/contracts';

import {HttpError, NetworkError} from './api';

const UNREACHABLE = "Can't reach Wisp. Try again later.";
const UNCONFIRMED = "Couldn't confirm it. Check if it saved.";
const LONGEST_WAIT = 59 * 60;

export function saveFailureText(error: unknown, message: string) {
  if (error instanceof NetworkError) return error.sent ? UNCONFIRMED : UNREACHABLE;
  if (error instanceof HttpError && error.status === 429)
    return tooManyRequestsLine(error.retryAfterSeconds);
  return message;
}

export const saveFailureTexts = (message: string) => [
  message,
  UNREACHABLE,
  UNCONFIRMED,
  tooManyRequestsLine(LONGEST_WAIT),
];
