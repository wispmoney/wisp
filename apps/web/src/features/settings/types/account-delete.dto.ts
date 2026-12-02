import {z} from 'zod';

import {twoStepCodeSchema} from '@/utils/reauth';

export const accountDeleteDtoSchema = z.object({
  password: z
    .string()
    .min(1, 'Please enter your password.')
    .max(255, 'Use 255 characters or fewer.'),
  twoStepCode: twoStepCodeSchema,
});

export type AccountDeleteDto = z.infer<typeof accountDeleteDtoSchema>;
