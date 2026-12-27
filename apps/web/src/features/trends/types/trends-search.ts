import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';
import {z} from 'zod';

import {accountsParam, dayParam, periodParams} from '@/features/banking/types/report-search';

import {CATEGORY_PERIOD_PATTERN} from '../utils/trends-period';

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

// TanStack Router: parses a search value that looks like a number as one.
const year = z.number().int().min(1900).max(2099);

export const trendsSubPageSearchSchema = z.object({
  period: z
    .union([z.string().regex(CATEGORY_PERIOD_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  merchant,
});

export type TrendsSubPageSearch = z.infer<typeof trendsSubPageSearchSchema>;
