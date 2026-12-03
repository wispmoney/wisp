import {z} from 'zod';

export const tokenSearchParamsSchema = z.object({
  token: z.string().uuid().optional().catch(undefined),
  email: z.string().email().optional().catch(undefined),
});

export type TokenSearchParams = z.infer<typeof tokenSearchParamsSchema>;
