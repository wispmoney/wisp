import type {SignUpErrorCode} from '@wisp/contracts';

import {HttpError} from '@/utils/api';

export const SIGN_UP_REFUSAL_MESSAGES: Record<SignUpErrorCode, string> = {
  disposable_email:
    "This looks like a disposable email address. Sign up with an address you'll keep.",
  sign_up_paused: 'Sign-ups are paused for today. Try again tomorrow.',
};

/** The typed reason sign-up or an address correction was refused; a 503 carries it in the body only. */
export function signUpRefusal(error: HttpError): SignUpErrorCode | undefined {
  const body = error.body;
  const code =
    error.code ??
    (body !== null && typeof body === 'object' && 'code' in body ? body.code : undefined);
  return code === 'disposable_email' || code === 'sign_up_paused' ? code : undefined;
}
