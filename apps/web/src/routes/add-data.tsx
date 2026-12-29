import {createFileRoute, redirect} from '@tanstack/react-router';

import {addDataSearchSchema} from '@/features/add-data/utils/add-data-address';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/add-data')({
  staticData: {screen: 'add-data'},
  head: pageHead('Add data'),
  component: () => null,
  validateSearch: addDataSearchSchema,
  beforeLoad: ({context, location, search}) => {
    if (!context.isAuthenticated && search.step === 'file')
      throw redirect({to: '/login', search: {redirect: location.href}});
    handleAuthenticatedRedirect(context, location);
  },
});
