import {z} from 'zod';

import {HttpError, isAuthError, isTwoStepErrorCode} from './api';

/** The authenticator app's six digits or a backup code, as typed; the API checks it. */
export const twoStepCodeSchema = z
  .string()
  .trim()
  .max(32, 'Use 32 characters or fewer.')
  .optional();

/** The request body's code: left out when the field is empty, so an account without two-factor authentication sends none. */
export const twoStepCodeOrNothing = (code: string | undefined) =>
  code?.trim() ? {twoStepCode: code.trim()} : {};

export const TWO_STEP_REQUIRED_MESSAGE =
  'Enter the code from your authenticator app or a backup code.';
export const TWO_STEP_INVALID_MESSAGE = "That code didn't work. Enter a new one.";

/**
 * Which field a refused re-ask belongs to: a wrong password, or a missing or wrong two-step code. Null for any other
 * failure, which the caller reports as it does today.
 */
export function reauthFailure(
  error: HttpError,
): {field: 'password' | 'twoStepCode'; message: string} | null {
  // Read first: the auth-error check narrows `error` away, as its classes share HttpError's shape.
  const {status, code} = error;
  if (status !== 401 || isAuthError(error)) return null;
  if (isTwoStepErrorCode(code)) {
    return {
      field: 'twoStepCode',
      message: code === 'two_step_required' ? TWO_STEP_REQUIRED_MESSAGE : TWO_STEP_INVALID_MESSAGE,
    };
  }
  return {field: 'password', message: 'Invalid password.'};
}
