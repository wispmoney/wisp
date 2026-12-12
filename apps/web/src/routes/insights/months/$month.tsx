import {createFileRoute, redirect} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';

import {MONTH_PATTERN} from '@/features/dashboard/utils/month';
import {insightsSearchSchema} from '@/features/insights/types/insights-search';

/** Old links and bookmarks to a month open Insights on it; one that names no month opens the running one. */
export const Route = createFileRoute('/insights/months/$month')({
  validateSearch: zodValidator(insightsSearchSchema.pick({compare: true})),
  beforeLoad: ({params: {month}, search}) => {
    const period = MONTH_PATTERN.test(month) ? month : undefined;
    throw redirect({to: '/insights', search: {...search, period}, replace: true});
  },
});
