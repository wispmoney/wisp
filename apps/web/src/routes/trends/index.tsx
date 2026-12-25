import {createFileRoute, useNavigate} from '@tanstack/react-router';

import {TrendsPage} from '@/features/trends/components/trends-page';
import {trendsSearchSchema} from '@/features/trends/types/trends-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/trends/')({
  head: pageHead('Trends'),
  component: Trends,
  validateSearch: trendsSearchSchema,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Trends() {
  const search = Route.useSearch();
  const navigate = useNavigate({from: Route.fullPath});
  return (
    <TrendsPage
      search={search}
      onChange={(next) => void navigate({search: (prev) => ({...prev, ...next})})}
      onMerchantClose={() =>
        void navigate({replace: true, search: (prev) => ({...prev, merchant: undefined})})
      }
    />
  );
}
