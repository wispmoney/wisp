import {z} from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const homeSearchSchema = z.object({
  period: isoDate.optional().catch(undefined),
  day: isoDate.optional().catch(undefined),
  accounts: z.array(z.string().uuid()).min(1).optional().catch(undefined),
});

export type HomeSearch = z.infer<typeof homeSearchSchema>;
