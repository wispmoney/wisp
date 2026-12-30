import {z} from 'zod';

import {accountsParam, dayParam, periodParams} from '@/features/banking/types/report-search';

export const homeSearchSchema = z.object({
  ...periodParams,
  day: dayParam,
  accounts: accountsParam,
});

export type HomeSearch = z.infer<typeof homeSearchSchema>;
