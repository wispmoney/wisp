import {createFileRoute} from '@tanstack/react-router';

import {StatsPage} from '@/features/operator/components/stats-page';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/stats/')({
  staticData: {screen: 'stats'},
  head: pageHead('Stats'),
  component: StatsPage,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});
