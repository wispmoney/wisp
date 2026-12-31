import {formatRetryAfter, tooManyRequestsMessage} from '@wisp/contracts';

import {HttpError, NetworkError} from './request-errors';

const UNREACHABLE = "Can't reach Wisp. Try again in a moment.";
const UNCONFIRMED = "Couldn't confirm it. Check it before you try again.";
const UNCONFIRMED_REPEATABLE = "Couldn't confirm it. You can send it again.";

export type SaveFailureOptions = {canSendAgain?: boolean};

const unconfirmed = ({canSendAgain}: SaveFailureOptions) =>
  canSendAgain ? UNCONFIRMED_REPEATABLE : UNCONFIRMED;

export const isRateLimited = (error: unknown): error is HttpError =>
  error instanceof HttpError && error.status === 429;

export const whenToTryAgain = (error: unknown) =>
  isRateLimited(error) ? formatRetryAfter(error.retryAfterSeconds) : 'Try again.';

export function saveFailureText(error: unknown, message: string, options: SaveFailureOptions = {}) {
  if (error instanceof NetworkError) return error.sent ? unconfirmed(options) : UNREACHABLE;
  if (isRateLimited(error)) return tooManyRequestsMessage(error.retryAfterSeconds);
  return message;
}

export const saveFailureTexts = (
  message: string,
  options: SaveFailureOptions = {},
): [string, ...string[]] => [
  message,
  UNREACHABLE,
  unconfirmed(options),
  ...[null, 59, 59 * 60].map(tooManyRequestsMessage),
];

export const withoutText = <Room>({room}: {room: Room}) => ({text: undefined, room});
