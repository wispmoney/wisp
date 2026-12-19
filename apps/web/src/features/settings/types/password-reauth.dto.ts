import {z} from 'zod';

import {twoFactorCodeSchema} from '@/utils/reauth';

export const passwordReauthDtoSchema = z.object({
  password: z
    .string()
    .min(1, 'Please enter your password.')
    .max(255, 'Use 255 characters or fewer.'),
  twoFactorCode: twoFactorCodeSchema,
});

export type PasswordReauthDto = z.infer<typeof passwordReauthDtoSchema>;
