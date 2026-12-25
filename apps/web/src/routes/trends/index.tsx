import {createFileRoute} from '@tanstack/react-router';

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
  return <TrendsPage search={Route.useSearch()} />;
}
