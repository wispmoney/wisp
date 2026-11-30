import {z} from 'zod';

export const accountDeleteDtoSchema = z.object({
  password: z
    .string()
    .min(1, 'Please enter your password.')
    .max(255, 'Use 255 characters or fewer.'),
});

export type AccountDeleteDto = z.infer<typeof accountDeleteDtoSchema>;
