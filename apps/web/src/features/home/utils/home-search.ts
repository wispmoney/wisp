import {z} from 'zod';

import {lenientListParam} from '@/features/banking/types/bank-transaction';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const homeSearchSchema = z.object({
  period: isoDate.optional().catch(undefined),
  day: isoDate.optional().catch(undefined),
  accounts: lenientListParam(z.string().uuid())
    .pipe(z.array(z.string()).min(1))
    .optional()
    .catch(undefined),
});

export type HomeSearch = z.infer<typeof homeSearchSchema>;
