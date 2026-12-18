import {createFileRoute, redirect} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';

import {insightsSearchSchema} from '@/features/insights/types/insights-search';

export const Route = createFileRoute('/insights/months/$month')({
  validateSearch: zodValidator(insightsSearchSchema.pick({compare: true})),
  beforeLoad: ({params: {month}, search}) => {
    throw redirect({to: '/insights', search: {...search, period: month}, replace: true});
  },
});
