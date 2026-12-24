import {z} from 'zod';

import {recurringSeriesKeySchema} from './bank-transaction';

export const recurringSearchSchema = z.object({
  series: recurringSeriesKeySchema.optional().catch(undefined),
  payment: z.string().uuid().optional().catch(undefined),
});

export type RecurringSearch = z.infer<typeof recurringSearchSchema>;
