import {z} from 'zod';

import {emailSchema, passwordSchema} from '@/types/validation';

export const credentialsSchema = z.object({email: emailSchema(), password: passwordSchema()});

export type Credentials = z.infer<typeof credentialsSchema>;
