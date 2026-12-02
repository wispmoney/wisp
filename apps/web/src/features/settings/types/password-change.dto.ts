import {z} from 'zod';

import {passwordSchema} from '@/types/validation';
import {twoStepCodeSchema} from '@/utils/reauth';

export const passwordChangeDtoSchema = z.object({
  newPassword: passwordSchema('Please enter your new password.'),
  currentPassword: passwordSchema('Please enter your current password.'),
  twoStepCode: twoStepCodeSchema,
});

export type PasswordChangeDto = z.infer<typeof passwordChangeDtoSchema>;
