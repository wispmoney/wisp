import {z} from 'zod';

import {recurringSeriesKeySchema} from '@/features/banking/types/bank-transaction';

export const recurringSearchSchema = z.object({
  kind: z.literal('income').optional().catch(undefined),
  day: z.iso.date().optional().catch(undefined),
  view: z.literal('all').optional().catch(undefined),
  series: recurringSeriesKeySchema.optional().catch(undefined),
  payment: z.string().uuid().optional().catch(undefined),
});

export type RecurringSearch = z.infer<typeof recurringSearchSchema>;
