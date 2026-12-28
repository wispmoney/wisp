import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';

import {daysAfter} from '@/utils/day-labels';

export const windowOf = (today: string) => ({
  from: today,
  to: daysAfter(today, RECURRING_UPCOMING_DAYS - 1),
});
