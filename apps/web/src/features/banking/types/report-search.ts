import {isValid, parseISO} from 'date-fns';
import {z} from 'zod';

import {lenientListParam} from './bank-transaction';

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((day) => isValid(parseISO(day)));

export const dayParam = calendarDay.optional().catch(undefined);

export const accountsParam = lenientListParam(z.string().uuid())
  .pipe(z.array(z.string()).min(1))
  .optional()
  .catch(undefined);
