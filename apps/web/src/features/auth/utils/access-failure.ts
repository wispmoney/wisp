import type {FormMessageContent} from '@/components/core/form-message';
import {HttpError, NetworkError} from '@/utils/api';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

const asFailure = (text: string): FormMessageContent => ({kind: 'failure', text});

export const accessFailureRoom = (message: string) => saveFailureTexts(message).map(asFailure);

export function accessFailure(
  error: unknown,
  message: string,
  {repeatable = true} = {},
): FormMessageContent {
  const unanswered = error instanceof NetworkError && error.sent;
  return asFailure(repeatable && unanswered ? message : saveFailureText(error, message));
}

export const SIGN_UP_CLOSED: FormMessageContent = {
  kind: 'warning',
  text: "Sign-up isn't open yet.",
};

export const signUpFailure = (error: unknown, message: string) =>
  error instanceof HttpError && error.status === 403 && !error.code
    ? SIGN_UP_CLOSED
    : accessFailure(error, message);
