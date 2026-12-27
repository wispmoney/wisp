import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';
import {z} from 'zod';

import {accountsParam, dayParam, periodParams} from '@/features/banking/types/report-search';

const compare = z.enum(['previous', 'lastYear']).optional().catch(undefined);
const merchant = z
  .string()
  .regex(new RegExp(MERCHANT_GROUP_ID_PATTERN))
  .optional()
  .catch(undefined);
const view = z.enum(['income', 'left-over', 'balance']).optional().catch(undefined);

export const trendsSearchSchema = z.object({
  view,
  ...periodParams,
  accounts: accountsParam,
  compare,
  by: z.enum(['merchant', 'tag']).optional().catch(undefined),
  merchant,
  day: dayParam,
});

export type TrendsSearch = z.infer<typeof trendsSearchSchema>;
export type TrendsView = NonNullable<TrendsSearch['view']> | 'spending';

export const categorySearchSchema = z.object({
  span: z.enum(['month', '6m', '12m', 'all']).optional().catch(undefined),
  ...periodParams,
  accounts: accountsParam,
  compare,
  merchant,
});

export type CategorySearch = z.infer<typeof categorySearchSchema>;
