import {INVALID_PASSWORD_CODE, TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import type {FieldValues, Path, UseFormSetError} from 'react-hook-form';
import {z} from 'zod';

import {HttpError, errorCode, isAuthError} from './api';

export const twoFactorCodeSchema = z
  .string()
  .trim()
  .max(32, 'Use 32 characters or fewer.')
  .optional();

export const twoFactorCodeOrNothing = (code: string | undefined) =>
  code?.trim() ? {twoFactorCode: code.trim()} : {};

const TWO_FACTOR_REQUIRED_MESSAGE = 'Enter the code from your authenticator app or a backup code.';
export const TWO_FACTOR_INVALID_MESSAGE = "That code didn't work. Enter a new one.";
const INVALID_PASSWORD_MESSAGE = 'That password is wrong. Try again.';

export function reauthFailure(
  error: HttpError,
): {field: 'password' | 'twoFactorCode'; message: string} | null {
  // TypeScript: a type guard for a class of the same shape narrows the other class away when false.
  const {status} = error;
  const code = errorCode(error, [...TWO_FACTOR_ERROR_CODES, INVALID_PASSWORD_CODE]);
  if (status !== 401 || isAuthError(error) || !code) return null;
  if (code === INVALID_PASSWORD_CODE) return {field: 'password', message: INVALID_PASSWORD_MESSAGE};
  return {
    field: 'twoFactorCode',
    message:
      code === 'two_factor_required' ? TWO_FACTOR_REQUIRED_MESSAGE : TWO_FACTOR_INVALID_MESSAGE,
  };
}

export const REFUSED = 'refused';

export const refuseField = <T extends FieldValues>(
  form: {setError: UseFormSetError<T>},
  field: Path<T>,
  message: string,
) => form.setError(field, {type: REFUSED, message});

export function showReauthFailure<T extends FieldValues>(
  form: {setError: UseFormSetError<T>},
  error: unknown,
  {passwordField = 'password' as Path<T>}: {passwordField?: Path<T>} = {},
): boolean {
  const failure = error instanceof HttpError ? reauthFailure(error) : null;
  if (!failure) return false;
  const field = failure.field === 'twoFactorCode' ? ('twoFactorCode' as Path<T>) : passwordField;
  refuseField(form, field, failure.message);
  return true;
}
