import {z} from 'zod';

import {twoFactorCodeSchema} from '@/utils/reauth';

/** The password asked again before a risky action, with the two-factor code when two-factor authentication is on. */
export const passwordReauthDtoSchema = z.object({
  password: z
    .string()
    .min(1, 'Please enter your password.')
    .max(255, 'Use 255 characters or fewer.'),
  twoFactorCode: twoFactorCodeSchema,
});

export type PasswordReauthDto = z.infer<typeof passwordReauthDtoSchema>;
