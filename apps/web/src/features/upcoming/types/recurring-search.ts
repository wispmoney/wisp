import {z} from 'zod';

import {recurringSeriesKeySchema} from '@/features/banking/types/bank-transaction';
import {MONTH_PATTERN} from '@/utils/month';

export const recurringSearchSchema = z
  .object({
    kind: z.literal('income').optional().catch(undefined),
    day: z.iso.date().optional().catch(undefined),
    view: z.enum(['all', 'changes', 'hidden']).optional().catch(undefined),
    month: z.string().regex(MONTH_PATTERN).optional().catch(undefined),
    series: recurringSeriesKeySchema.optional().catch(undefined),
    payment: z.string().uuid().optional().catch(undefined),
  })
  .transform(({payment, ...search}) => ({...search, payment: search.series && payment}));

export type RecurringSearch = z.infer<typeof recurringSearchSchema>;
export type RecurringView = NonNullable<RecurringSearch['view']>;
