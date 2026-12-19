import {createFileRoute, useNavigate} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';

import {InsightsPage} from '@/features/insights/components/insights-page';
import {insightsSearchSchema} from '@/features/insights/types/insights-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/trends/')({
  head: pageHead('Trends'),
  component: Trends,
  validateSearch: zodValidator(insightsSearchSchema),
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Trends() {
  const search = Route.useSearch();
  const navigate = useNavigate({from: Route.fullPath});
  return (
    <InsightsPage
      search={search}
      onChange={(next) => void navigate({search: (prev) => ({...prev, ...next})})}
      onMerchantClose={() =>
        void navigate({replace: true, search: (prev) => ({...prev, merchant: undefined})})
      }
    />
  );
}
