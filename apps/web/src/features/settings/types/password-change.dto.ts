import {z} from 'zod';

import {passwordSchema} from '@/types/validation';
import {twoFactorCodeSchema} from '@/utils/reauth';

export const passwordChangeDtoSchema = z.object({
  newPassword: passwordSchema('Enter your new password.'),
  currentPassword: passwordSchema('Enter your current password.'),
  twoFactorCode: twoFactorCodeSchema,
});

export type PasswordChangeDto = z.infer<typeof passwordChangeDtoSchema>;
