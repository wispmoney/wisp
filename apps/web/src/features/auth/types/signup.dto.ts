import {z} from 'zod';

import {logInDtoSchema} from './login.dto';

export const signUpDtoSchema = logInDtoSchema;

export type SignUpDto = z.infer<typeof signUpDtoSchema>;
