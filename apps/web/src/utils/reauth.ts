import {TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import type {FieldValues, Path, UseFormSetError} from 'react-hook-form';
import {z} from 'zod';

import {HttpError, INVALID_PASSWORD_MESSAGE, errorCode, isAuthError} from './api';

/** The authenticator app's six digits or a backup code, as typed; the API checks it. */
export const twoFactorCodeSchema = z
  .string()
  .trim()
  .max(32, 'Use 32 characters or fewer.')
  .optional();

/** The request body's code: left out when the field is empty, so an account without two-factor authentication sends none. */
export const twoFactorCodeOrNothing = (code: string | undefined) =>
  code?.trim() ? {twoFactorCode: code.trim()} : {};

const TWO_FACTOR_REQUIRED_MESSAGE = 'Enter the code from your authenticator app or a backup code.';
export const TWO_FACTOR_INVALID_MESSAGE = "That code didn't work. Enter a new one.";

/**
 * Which field a refused re-ask belongs to: a wrong password, or a missing or wrong two-factor code. Null for any other
 * failure, which the caller reports as it does today.
 */
export function reauthFailure(
  error: HttpError,
): {field: 'password' | 'twoFactorCode'; message: string} | null {
  // Read first: the auth-error check narrows `error` away, as its classes share HttpError's shape.
  const {status} = error;
  const code = errorCode(error, TWO_FACTOR_ERROR_CODES);
  if (status !== 401 || isAuthError(error)) return null;
  if (code) {
    return {
      field: 'twoFactorCode',
      message:
        code === 'two_factor_required' ? TWO_FACTOR_REQUIRED_MESSAGE : TWO_FACTOR_INVALID_MESSAGE,
    };
  }
  return {field: 'password', message: INVALID_PASSWORD_MESSAGE};
}

/**
 * Shows a refused re-ask on its field, focused: the two-factor code's `twoFactorCode`, else `passwordField`. False for
 * any other failure, which the caller reports itself.
 */
export function showReauthFailure<T extends FieldValues>(
  form: {setError: UseFormSetError<T>},
  error: unknown,
  {
    passwordField = 'password' as Path<T>,
    passwordMessage,
  }: {passwordField?: Path<T>; passwordMessage?: string} = {},
): boolean {
  const failure = error instanceof HttpError ? reauthFailure(error) : null;
  if (!failure) return false;
  if (failure.field === 'twoFactorCode') {
    form.setError('twoFactorCode' as Path<T>, {message: failure.message}, {shouldFocus: true});
  } else {
    form.setError(
      passwordField,
      {message: passwordMessage ?? failure.message},
      {shouldFocus: true},
    );
  }
  return true;
}
