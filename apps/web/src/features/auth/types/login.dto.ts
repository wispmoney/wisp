import {z} from 'zod';

import {emailSchema, passwordSchema} from '@/types/validation';
import {twoStepCodeSchema} from '@/utils/reauth';

export const logInDtoSchema = z.object({
  email: emailSchema(),
  password: passwordSchema(),
  twoStepCode: twoStepCodeSchema,
});

export type LogInDto = z.infer<typeof logInDtoSchema>;
