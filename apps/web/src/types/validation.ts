import {z} from 'zod';

const EMAIL_TOO_LONG = 'Use 255 characters or fewer.';
const EMAIL_INVALID = 'Enter an email address, such as user@example.com.';

const PASSWORD_TOO_SHORT = 'Use at least 8 characters.';
const PASSWORD_TOO_LONG = 'Use 255 characters or fewer.';

export const emailSchema = (requiredMessage = 'Enter your email address.') =>
  z.string(requiredMessage).min(1, requiredMessage).max(255, EMAIL_TOO_LONG).email(EMAIL_INVALID);

export const passwordSchema = (requiredMessage = 'Enter your password.') =>
  z
    .string(requiredMessage)
    .min(1, requiredMessage)
    .min(8, PASSWORD_TOO_SHORT)
    .max(255, PASSWORD_TOO_LONG);
