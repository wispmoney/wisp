import {createFileRoute} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';

import {HomePage} from '@/features/home/components/home-page';
import {homeSearchSchema} from '@/features/home/utils/home-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';

export const Route = createFileRoute('/')({
  component: HomePage,
  validateSearch: zodValidator(homeSearchSchema),
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});
