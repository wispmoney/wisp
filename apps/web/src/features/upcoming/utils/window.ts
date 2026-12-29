import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';

import {daysAfter} from '@/utils/calendar-days';

export const windowOf = (today: string) => ({
  from: today,
  to: daysAfter(today, RECURRING_UPCOMING_DAYS - 1),
});
