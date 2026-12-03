import {z} from 'zod';

import {emailSchema, passwordSchema} from '@/types/validation';
import {twoFactorCodeSchema} from '@/utils/reauth';

export const logInDtoSchema = z.object({
  email: emailSchema(),
  password: passwordSchema(),
  twoFactorCode: twoFactorCodeSchema,
});

export type LogInDto = z.infer<typeof logInDtoSchema>;
