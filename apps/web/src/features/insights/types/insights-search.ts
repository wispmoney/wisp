import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';
import {z} from 'zod';

import {PERIOD_PATTERN} from '../utils/insights-period';

export const insightsSearchSchema = z.object({
  /**
   * `month`, `6m`, `all` or a calendar year; the last 12 months without it. The address reads a year as a number and
   * keeps it one, so it reads `?period=2025` rather than a quoted string.
   */
  period: z
    .union([z.string().regex(PERIOD_PATTERN), z.number().int().min(1900).max(2099)])
    .optional()
    .catch(undefined),
  view: z.literal('table').optional().catch(undefined),
  merchant: z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN)).optional().catch(undefined),
  merchants: z.literal('all').optional().catch(undefined),
});

export type InsightsSearch = z.infer<typeof insightsSearchSchema>;

export const insightsPeriodSearchSchema = insightsSearchSchema.pick({period: true});

export type InsightsPeriodSearch = z.infer<typeof insightsPeriodSearchSchema>;
