import {z} from 'zod';

import {accountsParam, dayParam} from '@/features/banking/types/report-search';

export const homeSearchSchema = z.object({
  period: dayParam,
  day: dayParam,
  accounts: accountsParam,
});

export type HomeSearch = z.infer<typeof homeSearchSchema>;
