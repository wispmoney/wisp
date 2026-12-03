import type {SignUpErrorCode} from '@wisp/contracts';

import {HttpError, errorCode} from '@/utils/api';

export const SIGN_UP_REFUSAL_MESSAGES: Record<SignUpErrorCode, string> = {
  disposable_email:
    "This looks like a disposable email address. Sign up with an address you'll keep.",
  sign_up_paused: 'Sign-ups are paused for today. Try again tomorrow.',
};

const SIGN_UP_ERROR_CODES = Object.keys(SIGN_UP_REFUSAL_MESSAGES) as SignUpErrorCode[];

/** The typed reason sign-up or an address correction was refused. */
export const signUpRefusal = (error: HttpError) => errorCode(error, SIGN_UP_ERROR_CODES);
