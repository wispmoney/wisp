import {z} from 'zod';

import {recurringSeriesKeySchema} from './bank-transaction';

export const recurringSearchSchema = z.object({
  /** The series whose details are open, so a link can open them and Back from a payment returns. */
  series: recurringSeriesKeySchema.optional().catch(undefined),
  /** One of the open series' payments, shown in place of its details. */
  payment: z.string().uuid().optional().catch(undefined),
});

export type RecurringSearch = z.infer<typeof recurringSearchSchema>;
