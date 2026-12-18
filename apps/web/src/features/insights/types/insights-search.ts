import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';
import {z} from 'zod';

import {MONTH_PATTERN} from '@/features/dashboard/utils/month';

import {CATEGORY_PERIOD_PATTERN} from '../utils/insights-period';

/** The address reads a year as a number and keeps it one, so it says `?period=2025` rather than a quoted string. */
const year = z.number().int().min(1900).max(2099);
const compare = z.enum(['previous', 'lastYear']).optional().catch(undefined);

const tab = z.literal('cash').optional().catch(undefined);

export const insightsSearchSchema = z.object({
  tab,
  period: z
    .union([z.string().regex(MONTH_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  by: z.enum(['merchant', 'tag']).optional().catch(undefined),
  merchant: z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN)).optional().catch(undefined),
});

export type InsightsSearch = z.infer<typeof insightsSearchSchema>;

export const insightsSubPageSearchSchema = z.object({
  period: z
    .union([z.string().regex(CATEGORY_PERIOD_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  tab,
});

export type InsightsSubPageSearch = z.infer<typeof insightsSubPageSearchSchema>;
