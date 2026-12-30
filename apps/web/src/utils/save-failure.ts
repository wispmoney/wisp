import {formatRetryAfter, tooManyRequestsMessage} from '@wisp/contracts';

import {HttpError, NetworkError} from './api';

const UNREACHABLE = "Can't reach Wisp. Try again in a moment.";
const UNCONFIRMED = "Couldn't confirm it. Check it before you try again.";

export const isRateLimited = (error: unknown): error is HttpError =>
  error instanceof HttpError && error.status === 429;

export const whenToTryAgain = (error: unknown) =>
  isRateLimited(error) ? formatRetryAfter(error.retryAfterSeconds) : 'Try again.';

export function saveFailureText(error: unknown, message: string) {
  if (error instanceof NetworkError) return error.sent ? UNCONFIRMED : UNREACHABLE;
  if (isRateLimited(error)) return tooManyRequestsMessage(error.retryAfterSeconds);
  return message;
}

export const saveFailureTexts = (message: string): [string, ...string[]] => [
  message,
  UNREACHABLE,
  UNCONFIRMED,
  ...[null, 59, 59 * 60].map(tooManyRequestsMessage),
];

export const withoutText = <Room>({room}: {room: Room}) => ({text: undefined, room});
