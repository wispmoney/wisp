import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';
import {z} from 'zod';

import {MONTH_PATTERN} from '@/features/dashboard/utils/month';

import {CATEGORY_PERIOD_PATTERN} from '../utils/insights-period';

/** The address reads a year as a number and keeps it one, so it says `?period=2025` rather than a quoted string. */
const year = z.number().int().min(1900).max(2099);
/** What a period is compared with; its usual without it. */
const compare = z.enum(['previous', 'lastYear']).optional().catch(undefined);

/** Spending without it. */
const tab = z.literal('cash').optional().catch(undefined);

export const insightsSearchSchema = z.object({
  tab,
  /** A month or a year; the running month without it. */
  period: z
    .union([z.string().regex(MONTH_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  /** What Spending is grouped by; categories without it. */
  by: z.enum(['merchant', 'tag']).optional().catch(undefined),
  merchant: z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN)).optional().catch(undefined),
});

export type InsightsSearch = z.infer<typeof insightsSearchSchema>;

/** A category's page: its period, and the tab and comparison to go back to Insights with. */
export const insightsSubPageSearchSchema = z.object({
  /** `month`, `6m`, `all`, a month or a year; the last 12 months without it. */
  period: z
    .union([z.string().regex(CATEGORY_PERIOD_PATTERN), year])
    .optional()
    .catch(undefined),
  compare,
  tab,
});

export type InsightsSubPageSearch = z.infer<typeof insightsSubPageSearchSchema>;
