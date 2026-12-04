import {z} from 'zod';

const CODE_REGEX = /^[0-9]{6}$/;

export const searchParamsSchema = z.object({
  code: z
    .union([z.string().regex(CODE_REGEX), z.number().int().min(100000).max(999999)])
    .optional()
    .catch(undefined),
  email: z.string().email().optional().catch(undefined),
});

export type EmailVerifySearchParams = z.infer<typeof searchParamsSchema>;

export const emailVerifyFormSchema = z.object({
  code: z.string().regex(CODE_REGEX, {message: 'Please enter the 6-digit verification code.'}),
  password: z.string().min(1, {message: 'Please enter your password.'}),
});

export type EmailVerifyForm = z.infer<typeof emailVerifyFormSchema>;
