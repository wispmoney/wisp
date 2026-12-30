import {createFileRoute} from '@tanstack/react-router';

import {HomePage} from '@/features/home/components/home-page';
import {homeSearchSchema} from '@/features/home/utils/home-search';
import {forgetFirstHome} from '@/utils/first-home';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';

export const Route = createFileRoute('/')({
  component: HomePage,
  validateSearch: homeSearchSchema,
  onLeave: forgetFirstHome,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});
