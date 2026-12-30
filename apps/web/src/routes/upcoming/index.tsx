import {createFileRoute} from '@tanstack/react-router';

import {UpcomingPage} from '@/features/upcoming/components/upcoming-page';
import {recurringSearchSchema} from '@/features/upcoming/types/recurring-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/upcoming/')({
  head: pageHead('Upcoming'),
  component: Upcoming,
  validateSearch: recurringSearchSchema,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Upcoming() {
  return <UpcomingPage search={Route.useSearch()} />;
}
