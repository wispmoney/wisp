import {ACCOUNT_NAME_MAX_LENGTH} from '@wisp/contracts';
import {z} from 'zod';

const EMAIL_TOO_LONG = 'Use 255 characters or fewer.';
const EMAIL_INVALID = 'Enter an email address, such as user@example.com.';
export const EMAIL_PROBLEMS = [EMAIL_INVALID, EMAIL_TOO_LONG] as const;

const PASSWORD_TOO_SHORT = 'Use at least 8 characters.';
const PASSWORD_TOO_LONG = 'Use 255 characters or fewer.';
export const PASSWORD_PROBLEMS = [PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG] as const;

export const emailSchema = (requiredMessage = 'Enter your email address.') =>
  z.string(requiredMessage).min(1, requiredMessage).max(255, EMAIL_TOO_LONG).email(EMAIL_INVALID);

export const passwordSchema = (requiredMessage = 'Enter your password.') =>
  z
    .string(requiredMessage)
    .min(1, requiredMessage)
    .min(8, PASSWORD_TOO_SHORT)
    .max(255, PASSWORD_TOO_LONG);

export const nameSchema = z
  .string()
  .min(1, 'Enter your name.')
  .max(ACCOUNT_NAME_MAX_LENGTH, `Use ${ACCOUNT_NAME_MAX_LENGTH} characters or fewer.`);
