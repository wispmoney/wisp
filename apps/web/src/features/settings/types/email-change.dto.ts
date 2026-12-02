import {z} from 'zod';

import {emailSchema, passwordSchema} from '@/types/validation';
import {twoStepCodeSchema} from '@/utils/reauth';

export const emailChangeDtoSchema = z.object({
  newEmail: emailSchema('Please enter your new email address.'),
  currentPassword: passwordSchema('Please enter your current password.'),
  twoStepCode: twoStepCodeSchema,
});

export type EmailChangeDto = z.infer<typeof emailChangeDtoSchema>;
