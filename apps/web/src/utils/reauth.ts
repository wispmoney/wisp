import {z} from 'zod';

import {HttpError, isAuthError, isTwoFactorErrorCode} from './api';

/** The authenticator app's six digits or a backup code, as typed; the API checks it. */
export const twoFactorCodeSchema = z
  .string()
  .trim()
  .max(32, 'Use 32 characters or fewer.')
  .optional();

/** The request body's code: left out when the field is empty, so an account without two-factor authentication sends none. */
export const twoFactorCodeOrNothing = (code: string | undefined) =>
  code?.trim() ? {twoFactorCode: code.trim()} : {};

export const TWO_FACTOR_REQUIRED_MESSAGE =
  'Enter the code from your authenticator app or a backup code.';
export const TWO_FACTOR_INVALID_MESSAGE = "That code didn't work. Enter a new one.";

/**
 * Which field a refused re-ask belongs to: a wrong password, or a missing or wrong two-factor code. Null for any other
 * failure, which the caller reports as it does today.
 */
export function reauthFailure(
  error: HttpError,
): {field: 'password' | 'twoFactorCode'; message: string} | null {
  // Read first: the auth-error check narrows `error` away, as its classes share HttpError's shape.
  const {status, code} = error;
  if (status !== 401 || isAuthError(error)) return null;
  if (isTwoFactorErrorCode(code)) {
    return {
      field: 'twoFactorCode',
      message:
        code === 'two_factor_required' ? TWO_FACTOR_REQUIRED_MESSAGE : TWO_FACTOR_INVALID_MESSAGE,
    };
  }
  return {field: 'password', message: 'Invalid password.'};
}
