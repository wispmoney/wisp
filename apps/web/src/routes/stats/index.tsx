import {createFileRoute} from '@tanstack/react-router';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {StatsPage} from '@/features/operator/components/stats-page';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/stats/')({
  head: pageHead('Stats'),
  component: Stats,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Stats() {
  return (
    <AppBodyLayout>
      <h1 className='mb-5 text-page-title max-md:mb-4'>Stats</h1>
      <StatsPage />
    </AppBodyLayout>
  );
}
