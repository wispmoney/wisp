import {MERCHANT_GROUP_ID_PATTERN, PERIOD_INTERVALS} from '@wisp/contracts';
import {z} from 'zod';

import {accountsParam, dayParam} from '@/features/banking/types/report-search';

import {CATEGORY_PERIOD_PATTERN} from '../utils/trends-period';

const compare = z.enum(['previous', 'lastYear']).optional().catch(undefined);
const merchant = z
  .string()
  .regex(new RegExp(MERCHANT_GROUP_ID_PATTERN))
  .optional()
  .catch(undefined);
const tab = z.literal('cash').optional().catch(undefined);

export const trendsSearchSchema = z.object({
  tab,
  interval: z.enum(PERIOD_INTERVALS).optional().catch(undefined),
  period: dayParam,
  to: dayParam,
  accounts: accountsParam,
  compare,
  by: z.enum(['merchant', 'tag']).optional().catch(undefined),
  merchant,
  day: dayParam,
});

export type TrendsSearch = z.infer<typeof trendsSearchSchema>;

// TanStack Router: parses a search value that looks like a number as one.
const year = z.number().int().min(1900).max(2099);

export const trendsSubPageSearchSchema = z.object({
  period: z
    .union([z.string().regex(CATEGORY_PERIOD_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  tab,
  merchant,
});

export type TrendsSubPageSearch = z.infer<typeof trendsSubPageSearchSchema>;
