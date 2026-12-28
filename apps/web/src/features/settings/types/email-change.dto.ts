import {z} from 'zod';

import {emailSchema, passwordSchema} from '@/types/validation';
import {twoFactorCodeSchema} from '@/utils/reauth';

export const emailChangeDtoSchema = z.object({
  newEmail: emailSchema('Enter your new email address.'),
  currentPassword: passwordSchema('Enter your current password.'),
  twoFactorCode: twoFactorCodeSchema,
});

export type EmailChangeDto = z.infer<typeof emailChangeDtoSchema>;
