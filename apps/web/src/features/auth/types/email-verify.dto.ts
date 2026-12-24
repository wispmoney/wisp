import {z} from 'zod';

export const VERIFICATION_CODE = /^[0-9]{6}$/;

export const searchParamsSchema = z.object({
  code: z
    .union([z.string().regex(VERIFICATION_CODE), z.number().int().min(100000).max(999999)])
    .optional()
    .catch(undefined),
  email: z.string().email().optional().catch(undefined),
});

export type EmailVerifySearchParams = z.infer<typeof searchParamsSchema>;
