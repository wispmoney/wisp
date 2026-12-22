import {AUTH_ERROR_MESSAGES, INVALID_PASSWORD_CODE, TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import type {FieldValues, Path, UseFormSetError} from 'react-hook-form';
import {z} from 'zod';

import {errorCode} from './api';

export const twoFactorCodeSchema = z
  .string()
  .trim()
  .max(32, 'Use 32 characters or fewer.')
  .optional();

export const twoFactorCodeOrNothing = (code: string | undefined) =>
  code?.trim() ? {twoFactorCode: code.trim()} : {};

export function reauthFailure(
  error: unknown,
): {field: 'password' | 'twoFactorCode'; message: string} | null {
  const code = errorCode(error, [...TWO_FACTOR_ERROR_CODES, INVALID_PASSWORD_CODE]);
  if (!code) return null;
  return {
    field: code === INVALID_PASSWORD_CODE ? 'password' : 'twoFactorCode',
    message: AUTH_ERROR_MESSAGES[code],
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
  const failure = reauthFailure(error);
  if (!failure) return false;
  const field = failure.field === 'twoFactorCode' ? ('twoFactorCode' as Path<T>) : passwordField;
  refuseField(form, field, failure.message);
  return true;
}
